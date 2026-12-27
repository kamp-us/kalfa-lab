import { Effect } from "effect"
import type { Program } from "@kalfa/program"
import { Desk } from "./Desk.ts"

// Render now. The caller can run the returned Effect much later.
export const undoButton = (desk: Program.Client<typeof Desk>) =>
  Effect.map(desk.outputs.nextInNotes, Desk.outputs.nextInNotes.match({
    Empty: () => null,
    Blocked: ({ of, reason }) => ({ label: `Undo ${of}`, reason }),
    Ready: ({ of, edit }) => ({
      label: `Undo ${of}`,
      run: desk.operations.undoNotes({ edit }),
    }),
  }))
