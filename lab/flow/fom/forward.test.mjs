import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Schema as S } from 'effect'
import { Program } from '@kalfa/program'
import { memoryJournal } from '@kampus/tea/mem'
import { Native, nativeCaller } from '../host.ts'
import { handlerProgram, link } from './engine.ts'
import { linkOperation } from './operation.ts'
import { readJob, readScript } from './script.ts'

const order = S.Struct({count:S.Int, product:S.String})
class SoldOut extends S.TaggedError()('SoldOut', {remaining:S.Int}) {}
const warehouse = Program.make('Warehouse', {
  args:{}, events:{reserved:order}, outputs:{},
  operations:{reserve:{input:order, success:S.Boolean, error:SoldOut}},
})
const audit = Program.make('Audit',{args:{},events:{},outputs:{},operations:{record:{input:order,success:S.Boolean,error:S.Never}}})
const text = `from . use warehouse, audit
audit as log
warehouse as east
warehouse as west-2
operations order @west-2:reserve
on @east#reserved ( -> @log:record )`
const build = code => link(readScript({path:'stock.fab',text:code}),{warehouse,audit})

test('the public name selects one real recipient, not the event source, with its actual reply and refusal',async () => {
  const plan = build(text)
  const attempts = []
  const refusal = new SoldOut({remaining:2})
  const job = await Effect.runPromise(plan.launch(({alias}) => Effect.succeed({alias,notebook:`book:${alias}`,
    async invoke(method,request) {
      attempts.push({alias,method,request})
      return request.input.count > 2 ? {kind:'failure',error:refusal} : {kind:'success',value:false}
    },
  })))
  const service = job.public
  assert.deepEqual(Object.keys(service.program.operations),['order'])
  assert.equal(service.program.operations.order,warehouse.operations.reserve)
  assert.equal(service.notebook,'book:west-2')
  const input = {count:1,product:'ink'}
  const call = {target:['shop','order'],notebook:service.notebook,id:'one',input}
  assert.deepEqual(await service.invoke('send',call),{kind:'success',value:false})
  const other = {...call,id:'two',input:{...input,count:3}}
  for (const method of ['send','lookup']) assert.equal((await service.invoke(method,other)).error,refusal)
  await assert.rejects(service.invoke('send',{...call,target:['shop','reserve']}),/Missing operation/)
  await assert.rejects(service.invoke('lookup',{...call,notebook:'book:east'}),/Recipient changed/)
  assert.deepEqual(attempts, [call,other,other].map((request,i) => ({alias:'west-2',method:i===2?'lookup':'send',
    request:{...request,target:['west-2','reserve']}})))
})

test('real native refusal and original answer survive a lookup through the public operation',async () => {
  const ledger = memoryJournal({fenced:true})
  const work = []
  const entry = new Native(warehouse,warehouse.implement(() => Effect.succeed({outputs:{},operations:{
    reserve: input => Effect.suspend(() => {
      work.push(input)
      return input.count > 2 ? Effect.fail(new SoldOut({remaining:2})) : Effect.succeed(false)
    }),
  }})))
  const plan = build(text)
  const check = method => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const job = yield* plan.launch(({alias}) => {
      if (alias !== 'west-2') return Effect.succeed({alias,notebook:alias,invoke:assert.fail})
      return Effect.map(entry.connect(alias,ledger),host => ({...host,invoke:nativeCaller(host,{observe(){}})}))
    })
    const api = job.public
    const invoke = count => api.invoke(method,{notebook:api.notebook,target:['shop','order'],id:`order-${count}`,input:{product:'ink',count}})
    const refusal = yield* Effect.promise(() => invoke(3))
    assert.equal(refusal.kind,'failure')
    assert.ok(refusal.error instanceof SoldOut)
    assert.equal(refusal.error.remaining,2)
    assert.deepEqual(yield* Effect.promise(() => invoke(1)),{kind:'success',value:false})
  })))
  await check('send')
  await check('lookup')
  assert.deepEqual(work,[{product:'ink',count:3},{product:'ink',count:1}])
})

test('a grouped parent gets the forwarding child’s false answer or typed refusal, also on lookup',async () => {
  const stock = readJob({path:'stock.fab',text})
  assert.equal(stock.kind,'handlers')
  const child = handlerProgram(stock,{warehouse,audit})
  const order = readJob({path:'shop.fab',text:`from . use stock
stock as inventory
operations buy --count --product (
  -> @inventory:order
)`})
  assert.equal(order.kind,'operation')
  const shop = linkOperation(order.file,{stock:child.program},order)
  assert.equal(shop.program.operations.buy.error,SoldOut)
  const saved = new Map(), work = []
  const ledger = memoryJournal({fenced:true})
  const entry = new Native(warehouse,warehouse.implement(() => Effect.succeed({outputs:{},operations:{
    reserve: Effect.fn(function* (input) {
      work.push(input.count)
      if (input.count > 2) return yield* new SoldOut({remaining:2})
      return false
    }),
  }})))
  for (const method of ['send','lookup']) await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const root = yield* shop.launch(start => Effect.gen(function* () {
      const job = yield* child.configure(start.args,start.alias).launch(({alias}) => {
        if (alias !== 'west-2') return Effect.succeed({alias,notebook:alias,invoke:assert.fail})
        return Effect.map(entry.connect(alias,ledger),host => ({...host,invoke:nativeCaller(host,{observe(){}})}))
      })
      return job.public
    }),{load:id => saved.get(id),save:(id,value) => saved.set(id,structuredClone(value))})
    const buy = count => Effect.promise(() => root.invoke(method,{target:['store','buy'],notebook:'store',
      id:`cart-${count}`,input:{count,product:'ink'}}))
    const failed = yield* buy(4)
    assert.equal(failed.kind,'failure')
    assert.ok(failed.error instanceof SoldOut)
    assert.equal(failed.error.remaining,2)
    assert.deepEqual(yield* buy(1),{kind:'success',value:false})
  })))
  assert.deepEqual(work,[4,1])
})

test('reject a bad public operation at its own target before any setup',() => {
  for (const [padding,line,column] of [['',5,18],['\n  ',6,20]]) {
    const broken = text.replace('operations order @west-2:reserve',padding+'operations order @west-2:missing')
    assert.throws(() => build(broken), error => {
      assert.equal(error.diagnostic?.declared.code,'fabsh/missing-operation')
      assert.deepEqual(error.diagnostic.fields.location,{_tag:'repo',path:'stock.fab',line,column})
      assert.match(error.diagnostic.fields.hint,/@west-2:reserve/)
      return true
    })
  }
  for (const bad of ['@east:toString','@missing:reserve','@east:reserve extra','@east:reserve\noperations order @east:reserve','@east :reserve']) {
    assert.throws(() => build(text.replace('@west-2:reserve',bad)))
  }
})
