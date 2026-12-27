import { Effect } from "effect"
import type { Program } from "@kalfa/program"
import type { Desk } from "./Desk.ts"

// A caller sketch, not a rendered control. Each editor owns its own input.
export function editor(desk: Program.Client<typeof Desk>) {
  let draft = ""
  return {
    type(text: string) { draft = text },
    text: () => draft,
    submit: () => desk.operations.save({ text: draft }),
    archive: (id: number) => Effect.map(desk.operations.archive({ id }), target => ({
      message: "Note archived",
      label: "Undo",
      run: desk.operations.undoArchive(target),
    })),
  }
}
