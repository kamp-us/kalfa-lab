import { Effect, Schema } from "effect"
import { Program, Sequence, State } from "@kalfa/program"

const Text = Schema.Struct({ text: Schema.String })
const Note = Schema.Struct({ id: Schema.Int, text: Schema.String })
const NotesList = Schema.Array(Note)
const InvalidNote = Schema.TaggedStruct("InvalidNote", {})
const Id = Schema.Struct({ id: Schema.Int })
const NotActive = Schema.TaggedStruct("NotActive", Id.fields)

export const Notes = Program.make("Notes", {
  args: {},
  operations: {
    save: { input: Text, success: Note, error: InvalidNote },
    search: { input: Text, success: NotesList, error: Schema.Never },
    archive: { input: Id, success: Schema.Void, error: NotActive },
  },
  events: { saved: Note, archived: Id },
  outputs: { active: NotesList },
})

export type Notebook = Program.Client<typeof Notes>

export const NotesLive = Notes.implement(
  Effect.fn(function* ({ emit }) {
    const { ids, notes } = yield* State.Struct({
      ids: Sequence.make(7),
      notes: State.make(NotesList, []),
    })

    const save = Effect.fn(function* ({ text }: typeof Text.Type) {
      if (!text.trim()) return yield* Effect.fail(InvalidNote.make({}))

      const note = { id: yield* ids.next, text }
      yield* notes.update((all) => [...all, note])
      yield* emit("saved", note)
      return note
    })

    const search = ({ text }: typeof Text.Type) =>
      Effect.map(notes.get, all => all.filter(note => note.text.includes(text)))

    const archive = Effect.fn(function* ({ id }: typeof Id.Type) {
      const all = yield* notes.get
      if (!all.some(note => note.id === id)) {
        return yield* Effect.fail(NotActive.make({ id }))
      }
      yield* notes.update(rows => rows.filter(note => note.id !== id))
      yield* emit("archived", { id })
    })

    return {
      // Only the enclosing author can restore rows. No client method or ID reset.
      restoreRows: notes.set,
      operations: { save, search, archive },
      outputs: { active: notes.get },
    }
  }),
)
