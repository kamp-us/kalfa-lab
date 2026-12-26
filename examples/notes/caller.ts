import { Effect } from "effect"
import type { Notebook } from "./Notes.ts"

export const saveMilk = Effect.fn(function* (notes: Notebook) {
  const note = yield* notes.operations.save({ text: "milk" })
  return note.id
})
