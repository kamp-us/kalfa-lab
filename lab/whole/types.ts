import type { Effect } from "effect"
import type { Program } from "@kalfa/program"
import type { InvalidNote, Notebook, Target } from "../../examples/notes/whole/Notes.ts"
import { archive, save, search, undo } from "../../examples/notes/whole/caller.ts"

// Compiled, not executed. The client sees the public contract, never the state or services.
function calls(book: Notebook) {
  type Note = { readonly id: number; readonly text: string }
  const saved: Effect.Effect<Note, InvalidNote | Program.HostFailure> = save(book, "cart.ts")
  const matches: Effect.Effect<readonly Note[], Program.HostFailure> = search(book, "cart")
  const action: Effect.Effect<{ target: typeof Target.Type; active: readonly Note[] }, unknown> = archive(book, 7)
  // @ts-expect-error a note id is not an Archive action
  undo(book, { edit: 7 })
  // @ts-expect-error save can also fail with InvalidNote
  const infallible: Effect.Effect<Note, Program.HostFailure> = saved
  // @ts-expect-error handlers, private state and events are not client operations
  book.operations.restoreNote({ id: 7, text: "cart.ts" })
  // @ts-expect-error search returns to this caller, not a shared list of matches
  book.outputs.matches
  // @ts-expect-error Save takes text, not a caller-assigned id
  book.operations.save({ id: 7, text: "cart.ts" })
  return { saved, matches, action }
}
