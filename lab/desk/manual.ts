import { Effect, Schema } from "effect"
import { type Program, Sequence, State } from "@kalfa/program"
import { Change, Desk, makeDesk, NotesEdit, Target } from "../../examples/desk/Desk.ts"

const Entry = Schema.Struct({ edit: NotesEdit, change: Change })
export const Manual: Program.Setup<typeof Desk> = Desk.implement(Effect.fn(function* (env) {
  const { operations, outputs, capture, blocked, restore } = yield* makeDesk(env)
  const { editIds, last } = yield* State.Struct({
    editIds: Sequence.make(41),
    last: State.make(Schema.NullOr(Entry), null),
  })
  const save = Effect.fn(function* () {
    const change = yield* capture("Save")
    const note = yield* operations.save()
    yield* last.set({ edit: NotesEdit.make(yield* editIds.next), change })
    return note
  })
  const archive = Effect.fn(function* (input: typeof Desk.operations.archive.input.Type) {
    const change = yield* capture("Archive")
    yield* operations.archive(input)
    yield* last.set({ edit: NotesEdit.make(yield* editIds.next), change })
  })
  const nextInNotes = Effect.gen(function* () {
    const entry = yield* last.get
    if (!entry) return { _tag: "Empty" } as const
    const of = entry.change._tag
    const reason = yield* blocked(entry.change)
    if (reason !== null) return { _tag: "Blocked", of, reason } as const
    return { _tag: "Ready", of, edit: entry.edit } as const
  })
  const undoNotes = Effect.fn(function* (target: typeof Target.Type) {
    const entry = yield* last.get
    if (entry?.edit !== target.edit) return "Changed" as const
    if ((yield* blocked(entry.change)) !== null) return "Blocked" as const
    yield* restore(entry.change)
    yield* last.set(null)
    yield* env.emit("undone", target)
    return "Undone" as const
  })
  return {
    operations: { ...operations, save, archive, undoNotes },
    outputs: { ...outputs, nextInNotes },
  }
}))
