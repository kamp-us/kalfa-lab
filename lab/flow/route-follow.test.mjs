import test from 'node:test'
import assert from 'node:assert/strict'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'
import { compile } from './compile.ts'
import { run } from './flow.ts'

const refusal = tag => class Stop extends S.TaggedError()(tag, { why: S.String }) {}
const Old = refusal('Ask'), Twin = refusal('Ask'), New = refusal('AskAgain')
const Item = S.Struct({ text: S.String })
const Result = S.Struct({ count: S.Number })
const end = input => ({ input, success: S.String, error: S.Never })
function unit(error, event = Item, next = Result) {
  const start = { input: Item, success: Result, error }
  return Program.make('Unit', { args: {}, outputs: {}, events: { post: event, post2: event },
    operations: { go: start, go2: start, check: end(next), check2: end(next),
      ask: end(error), ask2: end(error) } })
}
function host(error) {
  const p = unit(error)
  return { alt: p, a: p, b: p, c: p, d: p }
}
const base = ['a', 'post', 'b', 'go', 'c', 'check', 'd', 'ask']
const other = ['alt', 'post2', 'alt', 'go2', 'alt', 'check2', 'alt', 'ask2']
const source = ([a,e,b,f,c,g,d,h], tag = 'Ask') => `on @${a}#${e} (
  -> @${b}:${f}
  -> @${c}:${g}
  on ${tag} -> @${d}:${h}
)`
function bound(names, catalog, error, tag) {
  let route
  const text = source(names, tag)
  const expected = { when: names.slice(0, 2), call: names.slice(2, 4), then: names.slice(4, 6),
    onError: [error, ...names.slice(6)] }
  assert.doesNotThrow(() => { route = compile(text, catalog) }, text)
  assert.deepEqual(route, expected, text)
  return { route, expected }
}

test('each of eight choices can move alone even when every alternative fits', () => {
  const catalog = host(Old)
  const retained = [base, ...base.map((_, i) => base.with(i, other[i])), other]
    .map(names => bound(names, catalog, Old))
  for (const { route, expected } of retained) assert.deepEqual(route, expected)
})

test('same dictionary and text: only the selected declaration changes', () => {
  const catalog = host(Old)
  const original = bound(base, catalog, Old)
  const reject = () => assert.throws(() => compile(source(base), catalog), Error)
  catalog.a = unit(Old, S.Struct({ text: S.String }))
  reject()
  catalog.a = catalog.alt
  catalog.c = unit(Old, Item, S.Struct({ count: S.Number }))
  reject()
  catalog.c = catalog.alt
  catalog.b = unit(Twin)
  reject()
  catalog.d = unit(Twin)
  const twin = bound(base, catalog, Twin)
  catalog.b = catalog.d = unit(New)
  reject()
  bound(base, catalog, New, 'AskAgain')
  assert.deepEqual(original.route, original.expected)
  assert.deepEqual(twin.route, twin.expected)
})

test('a pending first call can resolve to refusal after another route was compiled', async () => {
  const catalog = host(Old)
  const { route, expected } = bound(base, catalog, Old)
  const event = { id: 'one', source: ['a', 'post'], data: { text: 'keep me' } }
  const saved = new Map(), calls = []
  const outcomes = [{ kind: 'unknown' }, { kind: 'failure', error: new Old({ why: 'wait' }) },
    { kind: 'success', value: 'flagged' }]
  const record = method => async ({ target, notebook, id, input }) => {
    calls.push({ method, target: [...target], notebook, id, input: { ...input } })
    assert.ok(outcomes.length, 'unexpected dispatch')
    return outcomes.shift()
  }
  async function step(status, owner) {
    await assert.doesNotReject(async () => {
      const result = await run(route, catalog, event, {
        identify: alias => alias === 'b' ? owner : `book:${alias}`,
        load: key => saved.get(key), save: (key, value) => saved.set(key, value),
        send: record('send'), lookup: record('lookup')
      })
      assert.equal(result, status)
    })
  }
  await step('pending', 'original')
  assert.equal(typeof calls[0]?.id, 'string')
  const first = { method: 'send', target: ['b', 'go'], notebook: 'original', id: calls[0].id, input: { text: 'keep me' } }
  assert.deepEqual(calls, [first])
  bound(other, host(New), New, 'AskAgain')
  assert.deepEqual(route, expected)
  await step('pending', 'replacement')
  assert.deepEqual(calls, [first])
  await step('done', 'original')
  assert.equal(typeof calls[2]?.id, 'string')
  assert.deepEqual(calls, [first, { ...first, method: 'lookup' }, {
    method: 'send', target: ['d', 'ask'], notebook: 'book:d', id: calls[2].id, input: { _tag: 'Ask', why: 'wait' }
  }])
  await step('done', 'replacement')
  assert.equal(calls.length, 3)
})
