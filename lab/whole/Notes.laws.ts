import { Notes } from "../../examples/notes/whole/Notes.ts"
import { noEvent, onFailure, unchanged } from "./law.ts"

export const refusedSave = onFailure(Notes, "save", "InvalidNote",
  unchanged("active"),
  noEvent("saved"),
)
