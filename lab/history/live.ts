import type { Program } from "@kalfa/program"
import { Effect } from "effect"
import type { Notes } from "../../examples/notes/whole/Notes.ts"

type Emit = Parameters<Program.Setup<typeof Notes>>[0]["emit"]
type Save = Program.Handlers<typeof Notes>["operations"]["save"]

// The host doesn't expose the request ID to a handler. Observe just one fresh Save per process.
export function observeSave(save: Save, entered: () => void) {
  let seen: { input: Parameters<Save>[0], reply: typeof Notes.operations.save.success.Type } | undefined
  const run: Save = Effect.fn(function* (input) {
    const received = structuredClone(input)
    entered()
    const reply = yield* save(input)
    seen = { input: received, reply: structuredClone(reply) }
    return reply
  })
  return { run, observation: () => seen }
}

export function observe(emit: Emit, events: unknown[]): Emit {
  return (name, data) => Effect.tap(emit(name, data), () => Effect.sync(() => {
    events.push({ name, data: structuredClone(data) })
  }))
}
