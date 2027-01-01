import test from 'node:test'
import assert from 'node:assert/strict'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'
import { compile, run } from '../fom.ts'

const text = 'on @files#scanned ( -> { path: .path, change: .change, notes: @book.active } -> @report:review )'
const fields = { path: S.String, change: S.String }
const Rows = S.Array(S.Struct({ note: S.String }))
const program = (name, { outputs = {}, events = {}, operations = {} }) =>
  Program.make(name, { args: {}, outputs, events, operations })
const catalog = {
  files: program('Files', { events: { scanned: S.Struct(fields) } }),
  book: program('Book', { outputs: { active: Rows, archived: Rows, count: S.Number } }),
  report: program('Report', { operations: {
    review: { input: S.Struct({ ...fields, notes: Rows }), success: S.String, error: S.Never }
  } })
}
const event = id => ({ id, source: ['files', 'scanned'], data: { path: `${id}.md`, change: 'edit' } })
const ok = { kind: 'success', value: 'reviewed' }
function fixture() {
  const saved = new Map(), reads = [], sent = [], mapped = [], lookups = []
  const io = {
    identify: alias => `nb-${alias}`,
    load: id => structuredClone(saved.get(id)),
    save: (id, state) => saved.set(id, structuredClone(state)),
    mapped: value => mapped.push(structuredClone(value)),
    readOutput: async (_, output) => { reads.push(output); return io.rows },
    send: async req => { sent.push(structuredClone(req)); return io.answer },
    lookup: async req => { lookups.push(structuredClone(req)); return ok },
    answer: ok
  }
  return { io, reads, sent, mapped, lookups }
}

test('renamed reference waits for availability but accepts an empty array', async () => {
  const def = compile(text.replace('@book.active', '@book.archived'), catalog)
  const { io, reads, sent, mapped } = fixture()
  const e = event('first')
  assert.equal(await run(def, e, io), 'pending')
  assert.deepEqual(sent, [])
  assert.deepEqual(mapped, [])
  io.rows = []
  assert.equal(await run(def, e, io), 'done')
  assert.deepEqual(reads, ['archived', 'archived'])
  const input = { ...e.data, notes: [] }
  assert.deepEqual(mapped, [input])
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].target, ['report', 'review'])
  assert.equal(sent[0].notebook, 'nb-report')
  assert.deepEqual(sent[0].input, input)
})

test('lost answer recovers the saved request; the next event reads fresh rows', async () => {
  const def = compile(text, catalog)
  const { io, reads, sent, lookups, mapped } = fixture()
  const first = event('one'), next = event('two')
  const old = [{ note: 'old' }], fresh = [{ note: 'new' }]
  io.rows = old
  io.answer = { kind: 'unknown' }
  assert.equal(await run(def, first, io), 'pending')
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].input, { ...first.data, notes: old })
  io.rows = fresh
  io.answer = ok
  assert.equal(await run(compile(text, catalog), first, { ...io }), 'done')
  assert.deepEqual(lookups, [sent[0]])
  assert.equal(sent.length, 1)
  assert.deepEqual(reads, ['active'])
  assert.equal(await run(def, next, io), 'done')
  assert.deepEqual(reads, ['active', 'active'])
  assert.equal(sent.length, 2)
  assert.notEqual(sent[0].id, sent[1].id)
  assert.deepEqual(sent[1].input, { ...next.data, notes: fresh })
  assert.deepEqual(mapped, sent.map(req => req.input))
})

test('compile rejects missing outputs and incompatible notes schemas', () => {
  compile(text, catalog)
  for (const output of ['missing', 'count']) {
    assert.throws(() => compile(text.replace('@book.active', `@book.${output}`), catalog))
  }
})
