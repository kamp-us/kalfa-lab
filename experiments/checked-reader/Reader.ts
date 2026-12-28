import { Context, Effect, Schema } from "effect"
import { Tool } from "@kalfa/program/lab"

export const Theme = Schema.Literals(["dark", "light"])
export class NoTheme extends Schema.TaggedError<NoTheme>()("NoTheme", { path: Schema.String }) {}
export class ReadDenied extends Schema.TaggedError<ReadDenied>()("ReadDenied", { path: Schema.String }) {}
export class CanRead extends Context.Service<CanRead, (path: string) => boolean>()("reader/CanRead") {}
export class Load extends Context.Service<Load, (path: string) => string>()("reader/Load") {}
export class Observe extends Context.Service<Observe, (...event: unknown[]) => void>()("reader/Observe") {}

const ReadTheme = Tool.make("ReadTheme", {
  parameters: Schema.Struct({ path: Schema.String }), success: Theme, error: NoTheme,
  execute: Effect.fn(function* ({ path }: { readonly path: string }) {
    const load = yield* Load
    const value = load(path)
    if (!Schema.is(Theme)(value)) return yield* new NoTheme({ path })
    return value
  }),
})

// Test instrumentation sits on the private Tool, not only on the outside file call.
const observed = (path: string) => Effect.gen(function* () {
  const trace = yield* Observe
  trace("invoke", path)
  return yield* ReadTheme({ path }).pipe(
    Effect.tap(value => Effect.sync(() => trace("success", value))),
    Effect.tapError(error => Effect.sync(() => trace("failure", error instanceof NoTheme, error.path))),
  )
})

export const read = Effect.fn(function* (path: string) {
  const allows = yield* CanRead
  if (!allows(path)) return yield* new ReadDenied({ path })
  return yield* observed(path)
})
