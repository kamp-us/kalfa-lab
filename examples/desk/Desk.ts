import { Effect, Schema } from "effect"
import { Program, State } from "@kalfa/program"
import { Notes, NotesLive } from "../notes/find/Notes.ts"
import * as Undo from "./Undo.ts"

export const NotesEdit = Schema.Int.pipe(Schema.brand("NotesEdit"))
export const Target = Schema.Struct({ edit: NotesEdit })
const Pins = Schema.Array(Schema.Int)
const before = { rows: Notes.outputs.active, pins: Pins }
export const Change = Schema.TaggedUnion({
  Save: { ...before, draft: Schema.String },
  Archive: before,
})

export const Desk = Program.make("Desk", {
  args: {},
  operations: {
    ...Notes.operations,
    type: { input: Schema.String, success: Schema.Void, error: Schema.Never },
    save: { ...Notes.operations.save, input: Schema.Void },
    undoNotes: { input: Target, success: Undo.Outcome, error: Schema.Never },
  },
  events: { ...Notes.events, undone: Target },
  outputs: { ...Notes.outputs, pins: Pins, draft: Schema.String, nextInNotes: Undo.choice(NotesEdit) },
})

// Both the handwritten comparison and the library use the same Desk policy.
export const makeDesk = Effect.fn(function* (env: Parameters<Program.Setup<typeof Desk>>[0]) {
  const book = yield* NotesLive({ args: env.args, emit: env.emit })
  const { draft, pins } = yield* State.Struct({
    draft: State.make(Schema.String, ""),
    pins: State.make(Pins, []),
  })
  const save = Effect.fn(function* (_: void) {
    const note = yield* book.operations.save({ text: yield* draft.get })
    yield* pins.update(ids => [...ids, note.id])
    yield* draft.set("")
    return note
  })
  const archive = Effect.fn(function* (input: typeof Notes.operations.archive.input.Type) {
    yield* book.operations.archive(input)
    yield* pins.update(ids => ids.filter(id => id !== input.id))
  })
  const capture = Effect.fn(function* (label: typeof Change.Type["_tag"]) {
    const rows = yield* book.outputs.active
    const prior = yield* pins.get
    return label === "Save"
      ? { _tag: label, rows, pins: prior, draft: yield* draft.get } as const
      : { _tag: label, rows, pins: prior } as const
  })
  const blocked = (change: typeof Change.Type) => Effect.map(draft.get, text =>
    change._tag === "Save" && text !== "" ? "Draft changed" : null)
  const restore = Effect.fn(function* (change: typeof Change.Type) {
    yield* book.restoreRows(change.rows)
    yield* pins.set(change.pins)
    if (change._tag === "Save") yield* draft.set(change.draft)
  })
  return {
    operations: { type: draft.set, save, archive, search: book.operations.search },
    outputs: { ...book.outputs, draft: draft.get, pins: pins.get },
    capture, blocked, restore,
  }
})

export const DeskLive = Desk.implement(Effect.fn(function* (env) {
  const { operations, outputs, capture, blocked, restore } = yield* makeDesk(env)
  const { edits } = yield* State.Struct({
    edits: Undo.latest(NotesEdit, Change, { first: 41, capture, blocked, restore }),
  })
  const undoNotes = Effect.fn(function* (target: typeof Target.Type) {
    const result = yield* edits.undo(target)
    if (result === "Undone") yield* env.emit("undone", target)
    return result
  })
  return {
    operations: {
      ...operations,
      save: edits.record("Save", operations.save),
      archive: edits.record("Archive", operations.archive),
      undoNotes,
    },
    outputs: { ...outputs, nextInNotes: edits.next },
  }
}))
