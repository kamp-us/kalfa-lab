import test from 'node:test'
import assert from 'node:assert/strict'
import { Flow, FlowLive } from './Flow.ts'
import { Effect, Schema } from 'effect'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'

const names = ['notes', 'other']
const opaque = ' 旅行/0?x=é '
const whitespace = ' \t'
const invalid = [{ notebook: '' }, {}, { notebook: null }]

test('only prepare can represent an unbound notebook with null', () => {
  const bind = Schema.is(Flow.operations.bind.input)
  const prepared = Schema.is(Flow.operations.prepare.success)
  for (const name of names) {
    const request = { id: 'held', name, actor: 'ada', text: '' }
    assert.equal(prepared({ ...request, notebook: null }), true)
    assert.equal(prepared({ ...request, notebook: '' }), false)
    for (const fields of invalid) assert.equal(bind({ name, ...fields }), false)
    for (const notebook of ['0', opaque, whitespace]) {
      assert.equal(bind({ name, notebook }), true)
      assert.equal(prepared({ ...request, notebook }), true)
    }
  }
})

for (const name of names) {
  test(`${name}: invalid rebind preserves both selections now and after reopen`, async () => {
    const journal = memoryJournal({ fenced: true })
    const sibling = names.find(n => n !== name)
    const expected = { notes: null, other: null }
    let serial = 0
    const next = () => `call-${++serial}`

    function* check(host) {
      for (const key of names) {
        const input = { id: next(), name: key, actor: 'scout', text: key === name ? '' : 'held' }
        const actual = yield* host.client(next()).operations.prepare(input)
        assert.deepEqual(actual, { ...input, notebook: expected[key] })
      }
    }

    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const host = yield* open(Flow, FlowLive, journal)
      yield* check(host)
      for (const [key, notebook] of [[name, '0'], [sibling, opaque], [name, whitespace]]) {
        const ok = yield* Effect.match(host.client(next()).operations.bind({ name: key, notebook }), {
          onSuccess: value => value, onFailure: error => error,
        })
        assert.equal(ok, true)
        expected[key] = notebook
        yield* check(host)
      }
      for (const fields of invalid) {
        const id = next()
        const outcome = yield* Effect.match(host.client(id).operations.bind({ name, ...fields }), {
          onFailure: error => error,
          onSuccess: value => ({ accepted: value })
        })
        assert.deepEqual(outcome, { _tag: 'NotAccepted', id })
        yield* check(host)
      }
    })))
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const host = yield* open(Flow, FlowLive, journal)
      yield* check(host)
    })))
  })
}
