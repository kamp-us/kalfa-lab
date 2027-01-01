import test from 'node:test'
import assert from 'node:assert/strict'
import { compile, run } from './subject.mjs'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'

const fields = { path: S.String, change: S.String, notes: S.String }
const row = S.Struct(fields)
class Problem extends S.TaggedError('Problem')('Problem', { reason: S.String }) {}
const op = (input = row, error = S.Never) => ({ input, success: row, error })
const app = Program.make('X', { args: {}, outputs: {}, events: { ready: row }, operations: {
  a: op(), b: op(), c: op(), review: op(S.Struct(fields)), risky: op(row, Problem),
  flag: op(S.Struct({ text: S.String })), direct: op(Problem), number: op(S.Struct({ text: S.Number }))
} })
const build = body => compile(`on @in#ready ( ${body} )`, { in: app, x: app })
const data = { path: 'P', change: 'C', notes: 'N' }
const success = value => ({ kind: 'success', value })
const unknown = { kind: 'unknown' }
const failure = { kind: 'failure', error: new Problem({ reason: 'bad' }) }
function host(body, answers) {
  const def = build(body), sent = [], looked = [], mapped = []
  let saved, saves = 0
  const io = {
    identify: alias => `book:${alias}`, load: () => saved,
    save(id, state) { assert.equal(id, 'evt'); saved = JSON.parse(JSON.stringify(state)); saves++ },
    mapped: m => mapped.push(m),
    async send(r) {
      assert.ok(saves > sent.length); assert.equal(r.notebook, 'book:x')
      assert.equal(typeof r.id, 'string'); assert.ok(!sent.some(s => s.id === r.id))
      sent.push(r); return answers.shift()
    },
    async lookup(r) { looked.push(r); return answers.shift() }
  }
  return { sent, looked, mapped, tick: () => run(def, { id: 'evt', source: ['in','ready'], data }, io) }
}

test('single mapped call forwards all supplied fields', async () => {
  const h = host('-> { path: .path, change: .change, notes: .notes } -> @x:review', [success(data)])
  assert.equal(await h.tick(), 'done')
  assert.deepEqual(h.sent.map(r => [r.target,r.input]), [[['x','review'],data]])
  assert.deepEqual(h.mapped, [data])
})

test('resume middle site and retain named values across repeated operations', async () => {
  const h = host(`$raw -> @x:a $first -> { path: .change, change: .notes, notes: .path }
    -> @x:b -> @x:b -> { path: $raw.path, change: $first.change, notes: .notes } -> @x:c`,
    [success({ path:'1', change:'2', notes:'3' }), unknown, unknown, success(data),
      success({ ...data, notes:'last' }), success(data)])
  for (const status of ['pending','pending','done','done']) assert.equal(await h.tick(), status)
  assert.deepEqual(h.looked, [h.sent[1], h.sent[1]])
  assert.deepEqual(h.sent.map(r => r.target), ['a','b','b','c'].map(op => ['x',op]))
  const mid = { path:'2', change:'3', notes:'1' }, end = { ...data, change:'2', notes:'last' }
  assert.deepEqual(h.sent.map(r => r.input), [data,mid,data,end])
  assert.deepEqual(h.mapped, [mid,end])
})

test('first refusal bypasses success; either branch can end immediately', async () => {
  const direct = '-> @x:risky on Problem -> @x:direct'
  let rejected
  try { build(direct) } catch (error) { rejected = error.message }
  assert.equal(rejected, undefined, 'A handled call needs no success continuation')
  const ok = host(direct, [success(data)])
  assert.equal(await ok.tick(), 'done'); assert.equal(ok.sent.length, 1)
  const bad = host(direct, [failure, success(data)])
  assert.equal(await bad.tick(), 'done'); assert.deepEqual(bad.sent[1].target, ['x','direct'])
  assert.equal(bad.sent[1].input.reason, 'bad')
  const h = host(`$raw -> @x:risky -> @x:a -> @x:b on Problem (
    -> { path: $raw.path, why: .reason } -> { text: .why } -> @x:flag )`,
    [unknown, failure, unknown, success(data)])
  for (const status of ['pending','pending','done','done']) assert.equal(await h.tick(), status)
  assert.deepEqual(h.looked, h.sent)
  assert.deepEqual(h.sent.map(r => r.target), [['x','risky'],['x','flag']])
  assert.deepEqual(h.mapped, [{path:'P', why:'bad'}, {text:'bad'}])
  assert.deepEqual(h.sent[1].input, {text:'bad'})
})

test('reject malformed chains, schema mismatches, branch leaks and unhandled errors', () => {
  for (const body of ['', '-> @x:a -> { text: .path }', '-> @x:a -> @x:b -> @x:review',
    '-> { text: .path } -> @x:number', '-> { path: .path, change: .change } -> @x:review',
    '-> { text: .path, extra: .notes } -> @x:flag', '-> @x:risky', '-> @x:a -> @x:risky -> @x:b',
    '-> @x:risky -> @x:a -> @x:risky on Problem -> @x:direct',
    '-> @x:a on Problem -> @x:direct', '-> @x:risky on Other -> @x:direct',
    '-> @x:risky on Problem -> @x:risky', '-> @x:a -> @x:b $unused -> @x:c',
    '$v -> @x:a $v -> { text: $v.path } -> @x:flag',
    '-> @x:risky -> @x:a $v -> { text: $v.path } -> @x:flag on Problem ( -> { text: $v.path } -> @x:flag )'
  ]) assert.throws(() => build(body), body)
})
