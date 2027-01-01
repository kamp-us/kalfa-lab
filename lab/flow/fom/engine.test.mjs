import test from 'node:test'
import assert from 'node:assert/strict'
import { Effect, Schema as S } from 'effect'
import { Program } from '@kalfa/program'
import { readScript } from './script.ts'
import { bindings, link } from './engine.ts'

// Neither example's Programs. Both sinks accept the same fields; a wrong
// recipient can still give the right answer. The second sink loses an answer.
const price = S.Struct({symbol:S.String, cents:S.Int})
const order = S.Struct({...price.fields, limit:S.Int})
const op = input => ({input, success:S.Boolean, error:S.Never})
const room = {
  feed: Program.make('Feed', {args:{symbol:S.String}, events:{quoted:price}, operations:{}, outputs:{}}),
  sink: Program.make('Sink', {args:{}, events:{}, operations:{quote:op(price), order:op(order)}, outputs:{}}),
}
const limits = Program.make('Limits', {args:{}, events:{}, operations:{}, outputs:{limit:S.Int}})
const text = `from . use feed, sink
use @policy
feed --symbol "ABC" as market
sink as ledger
sink as account
on @market#quoted (
  -> { symbol: .symbol, cents: .cents, limit: @policy.limit }
  -> @account:order
)
on @market#quoted ( -> @ledger:quote )`
const read = text => readScript({path:'quotes.fab',text})
const source = ['market','quoted']

test('the caller binds an existing instance; malformed or duplicate choices fail', () => {
  const choose = command => bindings(command, 'quotes', ['policy'], {low:limits, high:limits})
  assert.equal(choose('quotes with { policy: @low } as job').get('policy'), 'low')
  for (const command of ['quotes as job', 'quotes with { policy: @other } as job',
    'quotes with { policy: @low, policy: @high } as job', '$quotes with { policy: @low } as job']) {
    assert.throws(() => choose(command))
  }
})

test('link all starts and calls before opening any Program', () => {
  const opened = []
  for (const [source, external, error] of [
    [text, {}, /Missing requirement @policy/],
    [text.replace('sink as ledger','other as ledger'), {policy:limits}, /Not imported/],
    [text.replace('"ABC"', '$ticker'), {policy:limits}, /Invalid argument/],
    [text.replace('--symbol "ABC" ', ''), {policy:limits}, /Missing argument/],
    [text.replace('ledger:quote','ledger:absent'), {policy:limits}, /Missing operation/],
    [text.replace('ledger:quote','ledger:order'), {policy:limits}, /input|match/],
  ]) {
    assert.throws(() => Effect.runSync(link(read(source), room, external).launch(start => {
      opened.push(start.alias)
      return Effect.die('unexpected open')
    })), error)
    assert.deepEqual(opened, [])
  }
})

test('a connector that opened a different alias must not receive calls', async () => {
  const job = link(read(text),room,{policy:limits})
  await assert.rejects(Effect.runPromise(job.launch(({alias}) => Effect.succeed({
    alias:alias === 'ledger' ? 'wrong' : alias, notebook:alias, invoke:assert.fail,
  }))), /Opened @wrong instead of @ledger/)
})

test('an unfamiliar file uses two instances, waits on one, and recovers the original answer', async () => {
  for (const swap of [false,true]) {
    const file = swap ? text.replace('@ledger:quote','@account:quote').replace('@account:order','@ledger:order') : text
    const [account,ledger] = swap ? ['ledger','account'] : ['account','ledger']
    const opened = [], calls = [], stored = new Map()
    const open = () => Effect.runPromise(link(read(file),room,{policy:limits}).launch(({name,alias,args}) => {
      opened.push([name,alias,{...args}])
      return Effect.succeed({alias,notebook:`instance/${alias}`, async invoke(method,request) {
        calls.push({alias,method,request:structuredClone(request)})
        if (alias === account && method === 'send') return {kind:'unknown'}
        return {kind:'success',value:true}
      }})
    }))
    let limit, reads = 0
    const io = {mapped() {}, load:key=>structuredClone(stored.get(key)), save:(k,v)=>stored.set(k,structuredClone(v)),
      async readOutput(alias,key) { assert.deepEqual([alias,key],['policy','limit']); reads++; return limit }}
    const event = {id:'tick/1',source,data:{symbol:'ABC',cents:23}}
    const first = await open()
    assert.deepEqual(opened,[['feed','market',{symbol:'ABC'}],['sink','ledger',{}],['sink','account',{}]])
    assert.equal(await first.handle(event,io),'pending')
    assert.deepEqual(calls.map(c=>c.alias),[ledger])
    assert.deepEqual(calls[0].request.input,event.data)
    limit = 24
    assert.equal(await (await open()).handle(event,io),'pending')
    assert.equal(calls[1].alias,account)
    assert.equal(calls[1].method,'send')
    assert.deepEqual(calls[1].request.input,{...event.data,limit:24})
    assert.notEqual(calls[0].request.id,calls[1].request.id)
    limit = 9
    for (let i=0; i<2; i++) {
      assert.equal(await (await open()).handle(event,io),'done')
      assert.equal(calls.length,3)
      assert.deepEqual(calls[2],{...calls[1],method:'lookup'})
      assert.equal(reads,2)
    }
  }
})
