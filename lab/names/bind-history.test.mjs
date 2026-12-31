import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect } from 'effect'
import { memoryJournal } from '@kampus/tea/mem'
import { open } from '@kalfa/program/lab'
import { project } from '../history/facts.mjs'
import { Flow, FlowLive } from './Flow.ts'

test('an empty address never enters the flow journal or consumes a request ID', async () => {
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
