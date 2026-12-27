import { Effect, Schema } from "effect"
import { Program, State } from "@kalfa/program"
import { Note, Notes, NotesLive } from "../notes/find/Notes.ts"
import * as Undo from "./Undo.ts"

export const ArchiveEdit = Schema.Int.pipe(Schema.brand("ArchiveEdit"))
export const Target = Schema.Struct({ edit: ArchiveEdit })
export { Unavailable } from "./Undo.ts"

export const Desk = Program.make("Desk", {
  args: {},
  operations: {
    ...Notes.operations,
    archive: { ...Notes.operations.archive, success: Target },
    undoArchive: { input: Target, success: Note, error: Undo.Unavailable },
  },
  events: { ...Notes.events, restored: Note },
  outputs: Notes.outputs,
})

export const DeskLive = Desk.implement(Effect.fn(function* (env) {
  const book = yield* NotesLive(env)
  const { archives } = yield* State.Struct({
    archives: Undo.make(ArchiveEdit, Note, 41),
  })
  const undoArchive = Effect.fn(function* (target: typeof Target.Type) {
    const note = yield* archives.take(target)
    yield* book.restoreNote(note)
    yield* env.emit("restored", note)
    return note
  })
  return {
    operations: { ...book.operations, archive: archives.record(book.archiveNote), undoArchive },
    outputs: book.outputs,
  }
}))
