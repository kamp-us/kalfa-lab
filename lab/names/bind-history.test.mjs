import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect } from 'effect'
import { memoryJournal } from '@kampus/tea/mem'
import { open } from '@kalfa/program/lab'
import { project } from '../history/facts.mjs'
import { Flow, FlowLive } from './Flow.ts'

function store() {
  const journal = memoryJournal({ fenced: true })
  const session = body => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Flow, FlowLive, journal)
    return yield* body(id => host.client(id).operations)
  })))
  async function bindings() {
    const entries = await journal.read('["Flow","log"]', 0)
    const { rows } = project(entries.entries)
    return rows.filter(row => row.kind === 'call' && row.call.operation === 'bind')
      .map(({ call }) => [call.id, call.input.notebook])
  }
  return { session, bindings }
}

test('an empty address never enters the flow journal or consumes a request ID', async () => {
  const { session, bindings } = store()
  const name = 'notes'
  await session(function* (ops) {
    yield* ops('first').bind({ name, notebook: 'C' })
    const refusal = yield* Effect.flip(ops('move').bind({ name, notebook: '' }))
    assert.deepEqual(refusal, { _tag: 'NotAccepted', id: 'move' })
  })
  assert.deepEqual(await bindings(), [['first', 'C']])
  await session(function* (ops) {
    const prepare = id => ops(id).prepare({ id, actor: 'ada', name, text: '' })
    assert.equal((yield* prepare('before')).notebook, 'C')
    assert.equal(yield* ops('move').bind({ name, notebook: 'D' }), true)
    assert.equal((yield* prepare('after')).notebook, 'D')
  })
  assert.deepEqual(await bindings(), [['first', 'C'], ['move', 'D']])
})

for (const name of ['notes', 'other']) {
  test(`${name}: a rejected bind neither consumes a new ID nor frees an accepted one`, async () => {
    const { session, bindings } = store()
    await session(function* (ops) {
      const bind = (id, notebook) => Effect.match(ops(id).bind({ name, notebook }), {
        onSuccess: answer => answer, onFailure: error => error,
      })
      const read = id => ops(id).prepare({ id, name, actor: 'noor', text: '' })
      assert.equal(yield* bind('first', 'C'), true)
      assert.deepEqual(yield* bind('first', ''), { _tag: 'NotAccepted', id: 'first' })
      assert.deepEqual(yield* bind('first', 'D'), { _tag: 'RequestConflict', id: 'first' })
      assert.equal((yield* read('unchanged')).notebook, 'C')
      assert.deepEqual(yield* bind('new', ''), { _tag: 'NotAccepted', id: 'new' })
      assert.equal((yield* read('before')).notebook, 'C')
      assert.equal(yield* bind('new', 'D'), true)
      assert.equal((yield* read('after')).notebook, 'D')
      assert.equal(yield* bind('first', 'C'), true)
      assert.equal((yield* read('after-old-answer')).notebook, 'D')
    })
    const accepted = [['first', 'C'], ['new', 'D']]
    assert.deepEqual(await bindings(), accepted)
    await session(function* (ops) {
      const conflict = yield* Effect.flip(ops('first').bind({ name, notebook: 'D' }))
      assert.deepEqual(conflict, { _tag: 'RequestConflict', id: 'first' })
      const result = yield* ops('again').prepare({ id: 'again', name, actor: 'noor', text: '' })
      assert.equal(result.notebook, 'D')
    })
    assert.deepEqual(await bindings(), accepted)
  })
}
