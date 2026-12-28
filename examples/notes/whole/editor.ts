import { Effect } from "effect"
import type { Program } from "@kalfa/program"
import type { Host } from "@kalfa/program/lab"
import type { Notes } from "./Notes.ts"
import { undo } from "./caller.ts"

// One editor with multiple open notebooks. The selection owns the view,
// but the notebook that answered Archive owns its Undo action.
export function editor(initial: Host<typeof Notes>) {
  let selected = initial

  const recoverUndo = Effect.fn(function* (pending: Program.OutcomeUnknown, id: number) {
    const origin = selected
    const target = yield* origin.recover(pending).operations.archive({ id })
    return { label: "Undo", run: undo(origin.client(), target) }
  })

  return {
    select(book: Host<typeof Notes>) { selected = book },
    active: Effect.suspend(() => selected.client().outputs.active),
    recoverUndo,
  }
}
