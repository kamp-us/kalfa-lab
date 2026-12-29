import type { Program } from "@kalfa/program"
import { Effect } from "effect"
import type { Notes } from "../../examples/notes/whole/Notes.ts"

type Emit = Parameters<Program.Setup<typeof Notes>>[0]["emit"]

export function observe(emit: Emit, events: unknown[]): Emit {
  return (name, data) => Effect.tap(emit(name, data), () => Effect.sync(() => {
    events.push({ name, data: structuredClone(data) })
  }))
}
