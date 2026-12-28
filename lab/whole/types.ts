import type { Effect } from "effect"
import type { Program } from "@kalfa/program"
import type { Unavailable } from "../../examples/desk/Undo.ts"
import type { InvalidNote, NotActive, Notebook, Target } from "../../examples/notes/whole/Notes.ts"
import { archive, save, search, undo } from "../../examples/notes/whole/caller.ts"

import type { editor } from "../../examples/notes/whole/editor.ts"

type Recovery = ReturnType<typeof editor>["recoverUndo"]
type Held = Effect.Success<ReturnType<Recovery>>
type Same<A, B> = [A, B] extends [B, A] ? true : false
type Expect<T extends true> = T
type Failure<F extends (...args: never[]) => Effect.Effect<unknown, unknown, never>> = Effect.Error<ReturnType<F>>
type Errors = [
  Expect<Same<Failure<typeof save>, InvalidNote | Program.HostFailure>>,
  Expect<Same<Failure<typeof search>, Program.HostFailure>>,
  Expect<Same<Failure<typeof archive>, NotActive | Program.HostFailure>>,
  Expect<Same<Failure<typeof undo>, Unavailable | Program.HostFailure>>,
  Expect<Same<Failure<Recovery>, NotActive | Program.HostFailure>>,
  Expect<Same<Effect.Error<Held["run"]>, Unavailable | Program.HostFailure>>,
]

// Compiled, not executed. The client sees the public contract, never the state or services.
function calls(book: Notebook, target: typeof Target.Type) {
  type Note = { readonly id: number; readonly text: string }
  const saved = save(book, "cart.ts")
  const note: Effect.Effect<Note, InvalidNote | Program.HostFailure> = saved
  const matches: Effect.Effect<readonly Note[], Program.HostFailure> = search(book, "cart")
  const action: Effect.Effect<{ target: typeof Target.Type; active: readonly Note[] }, NotActive | Program.HostFailure> = archive(book, 7)
  const result: Effect.Effect<{ restored: Note; active: readonly Note[] }, Unavailable | Program.HostFailure> = undo(book, target)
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
  return { note, matches, action, result }
}
