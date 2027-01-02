import { Effect, Schema } from 'effect'
import { Program } from '@kalfa/program'
import { Notes } from '../../../../examples/notes/whole/Notes.ts'

export const Inbox = Program.make('Inbox', {
  args: {}, outputs: {}, events: { received: Notes.events.saved },
  operations: { notify: { input: Notes.events.saved, success: Schema.Int, error: Schema.Never } },
})
export const liveInbox = (entered = () => {}) => Inbox.implement(({ emit }) => Effect.succeed({ outputs: {}, operations: {
  notify: Effect.fn(function* (note) {
    entered(note)
    yield* emit('received', note)
    return note.id
  }),
} }))
