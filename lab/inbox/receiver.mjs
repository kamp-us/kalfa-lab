// Each invocation lives for one receiver process. Only the first gets sender input.
import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Option, Schema } from 'effect'
import { Program, State } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { fileJournal } from '@kampus/tea/node'
import { openInbox } from './inbox.mjs'

const [root, slot, phase] = process.argv.slice(2)
const journal = fileJournal(join(root, slot), { fenced: true })
const entered = Promise.withResolvers()
const note = Schema.Struct({ number: Schema.Int, text: Schema.String })
const notes = Schema.Array(note)
const Feedback = Program.make('Feedback', {
  args: {}, outputs: { saved: notes }, events: { received: note },
  operations: { notify: { input: Schema.Struct({ note }), success: Schema.Int, error: Schema.Never } },
})
const decodeNotify = Schema.decodeUnknownOption(Feedback.operations.notify.input, { onExcessProperty: 'error' })
const live = Feedback.implement(Effect.fn(function* ({ emit }) {
  const { saved } = yield* State.Struct({ saved: State.make(notes, []) })
  const notify = Effect.fn(function* ({ note }) {
    appendFileSync(join(root, 'entries'), JSON.stringify([slot, phase, note]) + '\n')
    if (phase === 'hold') {
      entered.resolve()
      yield* Effect.never
    }
    yield* saved.update(all => [...all, note])
    yield* emit('received', note)
    return note.number
  })
  return { operations: { notify }, outputs: { saved: saved.get } }
}))

const send = data => writeSync(1, JSON.stringify(data) + '\n')
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Feedback, live, journal)
  const log = yield* Effect.promise(() => journal.read('["Feedback","log"]', 0))
  assert.equal(log._tag, 'read')
  const recipient = JSON.parse(log.entries[0].record).record.state.notebook
  const box = openInbox(root, recipient)
  const dispatch = request => {
    assert.equal(request.recipient, recipient)
    appendFileSync(join(root, 'dispatches'), JSON.stringify([phase, request]) + '\n')
    return host.client(request.id).operations.notify(request.input)
  }
  if (phase === 'hold') {
    let holding = false
    for (const request of JSON.parse(readFileSync(0, 'utf8'))) {
      const result = request.recipient === recipient && Option.isNone(decodeNotify(request.input))
        ? 'invalid' : box.accept(request)
      if (holding || result !== 'accepted') {
        send({ id: request.id, result })
        continue
      }
      send({ accepted: request.id })
      yield* Effect.forkChild(dispatch(box.pending()[0]))
      yield* Effect.promise(() => entered.promise)
      holding = true
    }
    process.exit(73)
  }
  for (const request of box.pending()) {
    const answer = yield* dispatch(request)
    send({ id: request.id, answer })
    if (phase === 'after-answer') process.exit(74)
    assert.equal(box.finish(request.id), true)
  }
  const saved = yield* host.client().outputs.saved
  send({ recipient, saved })
})))
