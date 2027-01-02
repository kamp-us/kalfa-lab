import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Schema as S } from 'effect'
import { Program } from '@kalfa/program'
import { readScript } from './script.ts'
import { handlerProgram } from './engine.ts'

const item = S.Struct({key:S.NonEmptyString, detail:S.String})
const source = Program.make('Source',{args:{},operations:{},outputs:{},events:{ready:item}})
const code = `from . use source
source as device
events delivered! { receipt }
on @device#ready -> { receipt: .key } -> #delivered!`
const build = text => handlerProgram(readScript({path:'ship.fab',text}),{source})

test('only the first saved final event wins, including on re-open with both inputs pending',async () => {
  for (const final of [true,false]) for (const order of [['41','42'],['42','41']]) {
    const script = build(final ? code : code.replaceAll('!',''))
    assert.equal(script.program.events.delivered.fields.receipt,S.NonEmptyString)
    const states = new Map()
    const emitted = () => [...states.values()].flatMap(row => row.emission ? [row.emission] : [])
    const progress = {
      load:id => states.get(id), save:(id,row) => states.set(id,structuredClone(row)),
      ended:() => emitted().find(event => event.final)?.name,
    }
    const launch = () => script.configure({}).launch(({alias}) => Effect.succeed({alias,notebook:'book',invoke:assert.fail}),progress)
    const act = async key => {
      const job = await Effect.runPromise(launch())
      return job.handle({id:key,source:['device','ready'],data:{key,detail:'private'}},{...progress,mapped(){}})
    }
    for (const key of [...order,...order]) assert.equal(await act(key),'done')
    assert.deepEqual(emitted().map(({id,...event}) => event),(final ? order.slice(0,1) : order)
      .map(receipt => ({name:'delivered',final,data:{receipt}})))
  }
})

test('reject bad declarations and targets before starting anything',() => {
  for (const [declaration,emit] of [['delivered!','delivered'],['delivered','delivered!'],['delivered!','other!']]) {
    for (const pad of ['', '   ']) {
      const broken = code.replace('events delivered!',`events ${declaration}`).replace('#delivered!',`${pad}#${emit}`)
      assert.throws(() => build(broken),error => {
        assert.equal(error.diagnostic.declared.code,'fabsh/event-mismatch')
        assert.deepEqual(error.diagnostic.fields.location,{_tag:'repo',path:'ship.fab',line:4,column:broken.split('\n')[3].indexOf('#'+emit)+1})
        assert.equal(error.diagnostic.fields.hint,`Emit #${declaration} here.`)
        return true
      })
    }
  }
  assert.throws(() => build(code+' -> @device:accept'),/event ends this chain/)
  assert.throws(() => build(code.replace('receipt:','other:')),/Wrong fields/)
  assert.throws(() => build(code.replace('{ receipt }','{ receipt, receipt }')),/Duplicate event field/)
  assert.throws(() => build(code.replace('events delivered! { receipt }','')),/Undeclared event/)
  assert.throws(() => build(code.replace(' -> { receipt: .key }','')),/Wrong fields/)
  assert.throws(() => build(code.replace('delivered!', 'delivered !')),/Attach !/)
  assert.throws(() => build(code).configure({}).launch(assert.fail),/persistent/)
})
