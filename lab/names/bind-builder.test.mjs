import test from 'node:test'
import assert from 'node:assert/strict'
import { Flow, FlowLive } from './Flow.ts'
import { Effect, Schema } from 'effect'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'

const names = ['notes', 'other']
const padded = '  e\u0301/📓:42\t'

test('bind requires a nonempty notebook; only a preparation can have no destination', () => {
  const bind = Schema.is(Flow.operations.bind.input)
  const prepared = Schema.is(Flow.operations.prepare.success)
  for (const name of names) {
    const input = { name, id: 'draft', actor: 'noor', text: '' }
    assert.equal(bind({ name }), false)
    assert.equal(prepared(input), false)
    for (const notebook of ['', null, 7, '0', ' ', padded]) {
      const valid = typeof notebook === 'string' && notebook.length > 0
      assert.equal(bind({ name, notebook }), valid)
      assert.equal(prepared({ ...input, notebook }), valid || notebook === null)
    }
  }
})

test('each binding survives rejected writes to either name and a clean reopen', async () => {
  const journal = memoryJournal({ fenced: true })
  let request = 0
  const nextId = () => `request-${++request}`
  function* check(host, notes, other) {
    for (const name of names) {
      const input = { id: nextId(), name, actor: 'scout', text: name === 'notes' ? '' : 'keep me' }
      const result = yield* host.client(nextId()).operations.prepare(input)
      assert.deepEqual(result, { ...input, notebook: name === 'notes' ? notes : other })
    }
  }
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Flow, FlowLive, journal)
    yield* check(host, null, null)
    for (const [name, notebook, notes, other] of [
      ['other', '0', null, '0'],
      ['notes', ' ', ' ', '0'],
      ['other', '\t', ' ', '\t'],
      ['notes', padded, padded, '\t'],
    ]) {
      const accepted = yield* Effect.match(host.client(nextId()).operations.bind({ name, notebook }), {
        onSuccess: value => value, onFailure: error => error,
      })
      assert.equal(accepted, true)
      yield* check(host, notes, other)
    }
    for (const name of names) {
      for (const input of [{ name }, { name, notebook: null }, { name, notebook: '' }]) {
        const id = nextId()
        const outcome = yield* Effect.match(host.client(id).operations.bind(input), {
          onFailure: error => error,
          onSuccess: value => value,
        })
        assert.deepEqual(outcome, { _tag: 'NotAccepted', id })
        yield* check(host, padded, '\t')
      }
    }
  })))
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Flow, FlowLive, journal)
    yield* check(host, padded, '\t')
  })))
})
