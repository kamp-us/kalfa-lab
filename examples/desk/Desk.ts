import { Schema } from "effect"
import { Program } from "@kalfa/program"
import { Note, Notes } from "../notes/find/Notes.ts"

export const ArchiveEdit = Schema.Int.pipe(Schema.brand("ArchiveEdit"))
export const Target = Schema.Struct({ edit: ArchiveEdit })
export const Unavailable = Schema.TaggedStruct("Unavailable", {})

export const Desk = Program.make("Desk", {
  args: {},
  operations: {
    ...Notes.operations,
    archive: { ...Notes.operations.archive, success: Target },
    undoArchive: { input: Target, success: Note, error: Unavailable },
  },
  events: { ...Notes.events, restored: Note },
  outputs: Notes.outputs,
})
