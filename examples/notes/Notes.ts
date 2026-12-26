import { Effect, Schema } from "effect"
import { type ClientOf, Program, Sequence, State } from "./lab.ts"

const Text = Schema.Struct({ text: Schema.String })
const Note = Schema.Struct({ id: Schema.Int, text: Schema.String })
const Active = Schema.Array(Note)
const InvalidNote = Schema.TaggedStruct("InvalidNote", {})

export const Notes = Program.make("Notes", {
  args: {},
  operations: {
    save: { input: Text, success: Note, error: InvalidNote },
  },
  events: { saved: Note },
  outputs: { active: Active },
})

export type Notebook = ClientOf<typeof Notes>

export const NotesLive = Notes.implement(
  Effect.fn(function* ({ emit }) {
    const { ids, notes } = yield* State.Struct({
      ids: Sequence.make(7),
      notes: State.make(Active, []),
    })

    const save = Effect.fn(function* ({ text }: typeof Text.Type) {
      if (!text.trim()) return yield* Effect.fail(InvalidNote.make({}))

      const note = { id: yield* ids.next, text }
      yield* notes.update((all) => [...all, note])
      yield* emit("saved", note)
      return note
    })

    return {
      operations: { save },
      outputs: { active: notes.get },
    }
  }),
)
