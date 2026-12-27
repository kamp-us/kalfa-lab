import { Context, Effect, Schema } from "effect"
import { Program, State } from "@kalfa/program"

export class ReadDenied extends Schema.TaggedError<ReadDenied>()("ReadDenied", { path: Schema.String }) {}
export class CanRead extends Context.Service<CanRead, (path: string) => boolean>()("reader/CanRead") {}
export class Load extends Context.Service<Load, (path: string) => readonly string[]>()("reader/Load") {}

// Check when the Effect runs, even when two callers share the very same Effect.
const read = Effect.fn(function* (path: string) {
  const allows = yield* CanRead
  if (!allows(path)) return yield* new ReadDenied({ path })
  const load = yield* Load
  return load(path)
})

export const Notes = Program.make("Notes", {
  args: {}, operations: {}, events: {},
  outputs: { title: Schema.String, lines: Schema.Array(Schema.String) },
})

const Title = Effect.fn(function* (source: ReturnType<typeof read>) {
  const title = yield* State.make(Notes.outputs.title, "")
  yield* Program.addInitializer(Effect.gen(function* () {
    const [heading] = yield* source
    yield* title.set(heading ?? "")
  }))
  return title.get
})

// The test can stop between the two jobs, after observing the staged title.
export const Import = (beforeBody: (heading: string) => void) => Notes.implement(Effect.fn(function* () {
  const source = read("notes.md")
  const { title, lines } = yield* State.Struct({
    title: Title(source),
    lines: State.make(Notes.outputs.lines, []),
  })
  yield* Program.addInitializer(Effect.gen(function* () {
    beforeBody(yield* title)
    const [, ...body] = yield* source
    yield* lines.set(body)
  }))
  return { operations: {}, outputs: { title, lines: lines.get } }
}))
