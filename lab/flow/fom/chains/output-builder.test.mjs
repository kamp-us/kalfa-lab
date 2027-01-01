import test from 'node:test'
import assert from 'node:assert/strict'
import { Schema } from 'effect'
import { compile, run } from '../fom.ts'

const source = 'on @files#scanned ( -> { path: .path, change: .change, notes: @book.active } -> @report:review )'
const scanned = Schema.Struct({ path: Schema.String, change: Schema.String })
const notes = Schema.Array(Schema.String)
const catalog = {
  files: { events: { scanned } },
  book: { outputs: { active: notes, title: Schema.String } },
  report: { operations: { review: {
    input: Schema.Struct({ ...scanned.fields, notes }), success: scanned, error: Schema.Never,
  } } },
}
const event = { id: 'scan', source: ['files', 'scanned'], data: { path: 'a', change: 'edit' } }
const ok = { kind: 'success', value: event.data }
function host() {
  let saved
  const sent = []
  return {
    sent, identify: name => name, mapped() {}, load: () => saved,
    save: (_, state) => { saved = structuredClone(state) },
    async send(request) { sent.push(request); return ok },
  }
}

test('saved review looks up the original input without reading again', async () => {
  const plan = compile(source, catalog)
  const io = host()
  io.readOutput = async (...args) => { assert.deepEqual(args, ['book', 'active']); return ['first'] }
  io.send = async request => { io.sent.push(request); return { kind: 'unknown' } }
  assert.equal(await run(plan, event, io), 'pending')
  assert.deepEqual(io.sent[0].input, { ...event.data, notes: ['first'] })
  io.readOutput = assert.fail
  io.lookup = async request => { assert.deepEqual(request, io.sent[0]); return ok }
  assert.equal(await run(plan, event, io), 'done')
  assert.equal(io.sent.length, 1)
})

test('unavailable waits; an empty array is a real output', async () => {
  const plan = compile(source, catalog)
  const io = host()
  assert.equal(await run(plan, event, io), 'pending')
  io.readOutput = async () => undefined
  assert.equal(await run(plan, event, io), 'pending')
  assert.equal(io.sent.length, 0)
  io.readOutput = async () => []
  assert.equal(await run(plan, event, io), 'done')
  assert.deepEqual(io.sent[0].input, { ...event.data, notes: [] })
})

test('rejects missing, inherited, mistyped, spaced and post-call reads at compile time', () => {
  for (const ref of ['@other.active', '@book.missing', '@constructor.active', '@book.toString',
    '@book.title', '@book .active', '@book. active']) {
    assert.throws(() => compile(source.replace('@book.active', ref), catalog), ref)
  }
  assert.throws(() => compile(source.replace(' )', source.slice(source.indexOf(' ->'))), catalog), /first call/)
})
