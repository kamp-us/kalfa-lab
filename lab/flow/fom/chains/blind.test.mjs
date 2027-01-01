import test from 'node:test'
import assert from 'node:assert/strict'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'
import { compile, run } from './subject.mjs'

const path = S.Struct({ path: S.String })
const text = S.Struct({ text: S.String })
class Problem extends S.TaggedError('Problem')('Problem', { reason: S.String }) {}
const op = (input = path, error = S.Never) => ({ input, success: path, error })
const program = (name, events, operations) => Program.make(name, { args: {}, outputs: {}, events, operations })
const catalog = {
  in: program('In', { ready: path }, {}),
  x: program('X', {}, { a: op(), b: op(), c: op(), check: op(path, Problem), flag: op(text),
    log: op(Problem), other: op(S.Struct({ path: S.String })), count: op(S.Struct({ n: S.Number })) })
}
const flow = (body, handler = '') => compile(`on @in#ready ( ${body} ${handler} )`, catalog)
const event = { id: 'evt', source: ['in', 'ready'], data: { path: 'start' } }
const ok = value => ({ kind: 'success', value: { path: value } })
const clone = value => JSON.parse(JSON.stringify(value))
function drive(definition, answers) {
  const store = new Map(), trace = [], requests = []
  const record = method => async request => {
    assert.ok(store.size, 'save before send')
    assert.equal(typeof request.id, 'string')
    assert.equal(request.notebook, `book:${request.target[0]}`)
    requests.push(clone(request))
    trace.push([method, request.target, request.input])
    assert.ok(answers.length, 'unexpected request')
    return answers.shift()
  }
  const next = () => run(definition, clone(event), {
    identify: alias => `book:${alias}`, load: id => store.has(id) ? clone(store.get(id)) : undefined,
    save: (id, checkpoint) => store.set(id, clone(checkpoint)), mapped: () => {},
    send: record('send'), lookup: record('lookup')
  })
  return { next, trace, requests }
}

test('one call consumes the result of consecutive mappings', async () => {
  const def = flow('$raw -> { original: $raw.path } -> { text: .original } -> @x:flag')
  const d = drive(def, [ok('end')])
  assert.equal(await d.next(), 'done')
  assert.deepEqual(d.trace, [['send', ['x', 'flag'], { text: 'start' }]])
})

test('restart resolves the middle request once, then runs the remaining sites', async () => {
  const def = flow('$raw -> @x:a -> { path: $raw.path } -> @x:b -> @x:b -> { path: .path } -> @x:c')
  const d = drive(def, [ok('one'), { kind: 'unknown' }, ok('two'), ok('three'), ok('end')])
  assert.equal(await d.next(), 'pending')
  assert.equal(d.trace.length, 2)
  assert.equal(await d.next(), 'done')
  assert.equal(await d.next(), 'done')
  assert.deepEqual(d.trace, [
    ['send', ['x', 'a'], { path: 'start' }], ['send', ['x', 'b'], { path: 'start' }],
    ['lookup', ['x', 'b'], { path: 'start' }], ['send', ['x', 'b'], { path: 'two' }],
    ['send', ['x', 'c'], { path: 'three' }]
  ])
  assert.deepEqual(d.requests[2], d.requests[1])
  assert.equal(new Set(d.requests.map(r => r.id)).size, 4)
})

test('first refusal takes only its handler, including when check is the last site', async () => {
  const handler = 'on Problem ( -> { text: .reason } -> @x:flag )'
  const failure = { kind: 'failure', error: new Problem({ reason: 'blocked' }) }
  for (const tail of ['', ' -> @x:b -> @x:c']) {
    let def
    try { def = flow('-> @x:check' + tail, handler) }
    catch (error) { assert.fail(`Valid handled call was rejected: ${error.message}`) }
    const d = drive(def, [failure, ok('handled')])
    assert.equal(await d.next(), 'done')
    assert.deepEqual(d.trace, [['send', ['x', 'check'], event.data], ['send', ['x', 'flag'], { text: 'blocked' }]])
    if (!tail) {
      const success = drive(def, [ok('accepted')])
      assert.equal(await success.next(), 'done')
      assert.equal(success.trace.length, 1)
    }
  }
  const direct = drive(flow('-> @x:check', 'on Problem -> @x:log'), [failure, ok('logged')])
  assert.equal(await direct.next(), 'done')
  assert.deepEqual(direct.requests.map(r => r.target), [['x', 'check'], ['x', 'log']])
})

test('reject invalid endings, links, error sites and name scope', () => {
  const handler = 'on Problem -> @x:log'
  for (const [body, extra] of [
    ['-> { path: .path }'], ['-> @x:a -> { path: .path }'], ['-> @x:check'],
    ['-> @x:a -> @x:check -> @x:c'], ['-> @x:a', handler], ['-> @x:a -> @x:check', handler],
    ['-> @x:check -> @x:b -> @x:check', handler], ['-> @x:a -> @x:b -> @x:other'],
    ['-> @x:a -> @x:b -> { n: .path } -> @x:count'], ['$raw -> @x:a'],
    ['$raw -> @x:a $raw -> { path: $raw.path } -> @x:b'],
    ['-> @x:check $good -> { path: $good.path } -> @x:b', 'on Problem ( -> { text: $good.path } -> @x:flag )']
  ]) assert.throws(() => flow(body, extra), body)
})
