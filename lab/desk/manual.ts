import { Effect, Schema } from "effect"
import { type Program, Sequence, State } from "@kalfa/program"
import { Note, NotesLive } from "../../examples/notes/find/Notes.ts"
import { ArchiveEdit, Desk, Target, Unavailable } from "../../examples/desk/Desk.ts"

const Entry = Schema.Struct({ edit: ArchiveEdit, note: Note })
export const Manual: Program.Setup<typeof Desk> = Desk.implement(Effect.fn(function* (env) {
  const book = yield* NotesLive(env)
  const { edits, pending } = yield* State.Struct({
    edits: Sequence.make(41),
    pending: State.make(Schema.Array(Entry), []),
  })
  const archive = Effect.fn(function* (input: typeof Desk.operations.archive.input.Type) {
    const note = yield* book.archiveNote(input)
    const edit = ArchiveEdit.make(yield* edits.next)
    yield* pending.update(entries => [...entries, { edit, note }])
    return { edit }
  })
  const undoArchive = Effect.fn(function* ({ edit }: typeof Target.Type) {
    const entry = (yield* pending.get).find(row => row.edit === edit)
    if (!entry) return yield* Effect.fail(Unavailable.make({}))
    yield* book.restoreNote(entry.note)
    yield* pending.update(entries => entries.filter(row => row.edit !== edit))
    yield* env.emit("restored", entry.note)
    return entry.note
  })
  return {
    operations: { ...book.operations, archive, undoArchive },
    outputs: book.outputs,
  }
}))
