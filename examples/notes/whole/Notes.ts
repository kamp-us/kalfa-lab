import { Effect, Schema } from "effect"
import { Program, Sequence, State } from "@kalfa/program"
import * as Undo from "../../desk/Undo.ts"
import { readTheme, Theme } from "./Theme.ts"

const Text = Schema.Struct({ text: Schema.String })
const Id = Schema.Struct({ id: Schema.Int })
const Note = Schema.Struct({ ...Id.fields, ...Text.fields })
const NotesList = Schema.Array(Note)
const ArchiveEdit = Schema.Int.pipe(Schema.brand("ArchiveEdit"))
export const Target = Schema.Struct({ edit: ArchiveEdit })
export class InvalidNote extends Schema.TaggedError<InvalidNote>()("InvalidNote", {}) {}
export class NotActive extends Schema.TaggedError<NotActive>()("NotActive", Id.fields) {}

export const Notes = Program.make("Notes", {
  args: {},
  operations: {
    save: { input: Text, success: Note, error: InvalidNote },
    search: { input: Text, success: NotesList, error: Schema.Never },
    archive: { input: Id, success: Target, error: NotActive },
    undoArchive: { input: Target, success: Note, error: Undo.Unavailable },
  },
  outputs: { active: NotesList, theme: Theme },
  events: { saved: Note, archived: Id, restored: Note },
})

export type Notebook = Program.Client<typeof Notes>

export const NotesLive = Notes.implement(Effect.fn(function* ({ emit }) {
  const { ids, notes, archives, theme } = yield* State.Struct({
    ids: Sequence.make(7),
    notes: State.make(NotesList, []),
    archives: Undo.make(ArchiveEdit, Note, 41),
    theme: State.make(Theme, "light"),
  })

  yield* Program.addInitializer(Effect.gen(function* () {
    const choice = yield* readTheme("theme.txt").pipe(
      Effect.catchTag("NoTheme", () => Effect.succeed("light" as const)),
    )
    yield* theme.set(choice)
  }))

  const save = Effect.fn(function* ({ text }: typeof Text.Type) {
    if (!text.trim()) return yield* new InvalidNote()
    const note = { id: yield* ids.next, text }
    yield* notes.update(all => [...all, note])
    yield* emit("saved", note)
    return note
  })

  const search = ({ text }: typeof Text.Type) =>
    Effect.map(notes.get, all => all.filter(note => note.text.includes(text)))

  const archive = archives.record(Effect.fn(function* ({ id }: typeof Id.Type) {
    const note = (yield* notes.get).find(row => row.id === id)
    if (!note) return yield* new NotActive({ id })
    yield* notes.update(all => all.filter(row => row.id !== id))
    yield* emit("archived", { id })
    return note
  }))

  const undoArchive = Effect.fn(function* (target: typeof Target.Type) {
    const note = yield* archives.take(target)
    yield* notes.update(all => [...all, note].sort((a, b) => a.id - b.id))
    yield* emit("restored", note)
    return note
  })

  return {
    operations: { save, search, archive, undoArchive },
    outputs: { active: notes.get, theme: theme.get },
  }
}))
