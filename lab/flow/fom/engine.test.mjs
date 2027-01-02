import test from 'node:test'
import assert from 'node:assert/strict'
import { Effect, Schema as S } from 'effect'
import { Program } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'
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

const branch = S.optionalKey(S.String)
const config = args => Program.make('Config', {args, events:{}, operations:{}, outputs:{}})
const optional = config({branch})
const mixed = config({branch, count:S.NumberFromString, limit:S.optionalKey(S.NumberFromString.check(S.isInt()))})
const withStart = line => text.replace('use feed, sink', 'use feed, sink, config').replace('on @market', `${line}\non @market`)

test('literal starts deliver the same decoded arguments as bare Program setup', async () => {
  for (const [program, line, expected] of [
    [optional, 'config as job', {}],
    [optional, 'config --branch main as job', {branch:'main'}],
    [mixed, 'config --count 13 as job', {count:13}],
    [mixed, 'config --limit 7 --count "42" --branch "release candidate" as job', {branch:'release candidate', count:42, limit:7}],
  ]) {
    const bare = [], launched = []
    const record = seen => program.implement(({args}) => {
      seen.push(args)
      return Effect.succeed({operations:{}, outputs:{}})
    })
    const direct = program === optional && !expected.branch ? [] : [expected]
    await Effect.runPromise(Effect.scoped(open(program, record(bare), memoryJournal({fenced:true}), ...direct)))
    const job = link(read(withStart(line)), {...room, config:program}, {policy:limits})
    await Effect.runPromise(Effect.scoped(job.launch(({alias,args}) => Effect.gen(function* () {
      if (alias === 'job') yield* open(program, record(launched), memoryJournal({fenced:true}), args)
      return {alias, notebook:alias, invoke:assert.fail}
    }))))
    assert.deepEqual(bare, [expected])
    assert.deepEqual(launched, bare)
  }
})

test('check that every start can be stored before opening the first instance', () => {
  // 001 is a valid three-digit literal, but the number 1 encodes back to just "1".
  const code = S.String.check(S.isPattern(/^\d{3}$/)).pipe(S.decodeTo(S.NumberFromString))
  const declarations = {...room, config:config({code})}
  const file = withStart('config --code "123" as first\nconfig --code "001" as last')
  const opened = []
  assert.throws(() => Effect.runSync(link(read(file), declarations, {policy:limits}).launch(({alias}) => {
    opened.push(alias)
    return Effect.succeed({alias, notebook:alias, invoke:assert.fail})
  })), error => {
    assert.equal(error.message, 'Invalid argument --code for config')
    assert.equal(error.diagnostic.fields.location.column, 15)
    assert.match(error.diagnostic.fields.hint, /stored/)
    return true
  })
  assert.deepEqual(opened, [])
  const valid = link(read(file.replace('001','456')), declarations, {policy:limits})
  assert.deepEqual(valid.starts.slice(-2).map(start => start.args), [{code:123},{code:456}])
})

test('bad flags on the last start identify the token before any connection opens', () => {
  for (const [line, key, token] of [
    ['config --branch main as job', 'count', 'job'],
    ['config --count 1 --count 2 as job', 'count', '--count'],
    ['config --count 1 --brnch main as job', 'brnch', '--brnch'],
    ['\nconfig --brnch main --count 1 as job', 'brnch', '--brnch'],
    ['config --count 1 --branch $ref as job', 'branch', '$ref'],
    ['config --count 1 --limit "2.5" as job', 'limit', '"2.5"'],
    ['sink --branch main as job', 'branch', '--branch'],
  ]) {
    const file = withStart(line), opened = []
    const before = file.slice(0, file.lastIndexOf(token)).split('\n')
    const kind = token === 'job' ? 'Missing' : 'Invalid'
    assert.throws(() => Effect.runSync(link(read(file), {...room, config:mixed}, {policy:limits}).launch(({alias}) => {
      opened.push(alias)
      return Effect.die('unexpected open')
    })), error => {
      assert.equal(error.message, `${kind} argument --${key} for ${line.trim().split(' ')[0]}`)
      assert.equal(error.diagnostic.declared.code, `fabsh/${kind.toLowerCase()}-argument`)
      assert.deepEqual(error.diagnostic.fields.location, {
        _tag:'repo', path:'quotes.fab', line:before.length, column:before.at(-1).length + 1,
      })
      return true
    })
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
