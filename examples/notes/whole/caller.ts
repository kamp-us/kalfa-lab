import { Effect } from "effect"
import type { Notebook, Target } from "./Notes.ts"

export const save = (book: Notebook, text: string) => book.operations.save({ text })

export const search = (book: Notebook, text: string) => book.operations.search({ text })

export const archive = Effect.fn(function* (book: Notebook, id: number) {
  const target = yield* book.operations.archive({ id })
  return { target, active: yield* book.outputs.active }
})

export const undo = Effect.fn(function* (book: Notebook, target: typeof Target.Type) {
  const restored = yield* book.operations.undoArchive(target)
  // A retry can return an earlier success. Read today's list separately.
  const active = yield* book.outputs.active
  return { restored, active }
})
