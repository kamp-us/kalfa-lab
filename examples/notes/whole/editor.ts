import { Effect } from "effect"
import type { Program } from "@kalfa/program"
import type { Notebook } from "./Notes.ts"
import { undo } from "./caller.ts"

type OpenBook = {
  client(): Notebook
  recover(pending: Program.OutcomeUnknown): Pick<Notebook, "operations">
}

// One editor with multiple open notebooks. The selection owns the view,
// but the notebook that answered Archive owns its Undo action.
export function editor(initial: OpenBook) {
  let selected = initial

  const recoverUndo = Effect.fn(function* (pending: Program.OutcomeUnknown, id: number) {
    const origin = selected
    const target = yield* origin.recover(pending).operations.archive({ id })
    return { label: "Undo", run: undo(origin.client(), target) }
  })

  return {
    select(book: OpenBook) { selected = book },
    active: Effect.suspend(() => selected.client().outputs.active),
    recoverUndo,
  }
}
