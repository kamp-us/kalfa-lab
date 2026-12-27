import { Effect, Schema } from "effect"
import { Program, Sequence, State } from "@kalfa/program"

const Text = Schema.Struct({ text: Schema.String })
export const Note = Schema.Struct({ id: Schema.Int, text: Schema.String })
const NotesList = Schema.Array(Note)
export class InvalidNote extends Schema.TaggedError<InvalidNote>()("InvalidNote", {}) {}
const Id = Schema.Struct({ id: Schema.Int })
export class NotActive extends Schema.TaggedError<NotActive>()("NotActive", Id.fields) {}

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
      if (!text.trim()) return yield* new InvalidNote()

      const note = { id: yield* ids.next, text }
      yield* notes.update((all) => [...all, note])
      yield* emit("saved", note)
      return note
    })

    const search = ({ text }: typeof Text.Type) =>
      Effect.map(notes.get, all => all.filter(note => note.text.includes(text)))

    const archiveNote = Effect.fn(function* ({ id }: typeof Id.Type) {
      const note = (yield* notes.get).find(row => row.id === id)
      if (!note) return yield* new NotActive({ id })
      yield* notes.update(rows => rows.filter(row => row.id !== id))
      yield* emit("archived", { id })
      return note
    })
    const archive = (input: typeof Id.Type) => Effect.asVoid(archiveNote(input))
    // IDs increase in save order. Restore only this note, not a snapshot of the list.
    const restoreNote = (note: typeof Note.Type) =>
      notes.update(rows => [...rows, note].sort((a, b) => a.id - b.id))

    return {
      archiveNote, restoreNote,
      operations: { save, search, archive },
      outputs: { active: notes.get },
    }
  }),
)
