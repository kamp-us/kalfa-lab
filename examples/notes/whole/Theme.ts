import { Context, Effect, Schema } from "effect"
import { Tool } from "@kalfa/program/lab"

export const Theme = Schema.Literals(["dark", "light"])
export class NoTheme extends Schema.TaggedError<NoTheme>()("NoTheme", { path: Schema.String }) {}
export class ReadDenied extends Schema.TaggedError<ReadDenied>()("ReadDenied", { path: Schema.String }) {}
export class CanRead extends Context.Service<CanRead, (path: string) => boolean>()("theme/CanRead") {}
export class Load extends Context.Service<Load, (path: string) => string | undefined>()("theme/Load") {}

// Keep the public choice or a typed failure, never the raw file or permission.
const loadTheme = Tool.make("ReadTheme", {
  parameters: Schema.Struct({ path: Schema.String }), success: Theme, error: NoTheme,
  execute: Effect.fn(function* ({ path }: { readonly path: string }) {
    const load = yield* Load
    const choice = load(path)
    if (!Schema.is(Theme)(choice)) return yield* new NoTheme({ path })
    return choice
  }),
})

const ReadTheme = (input: { path: string }) =>
  loadTheme(input).pipe(Effect.withSpan("Notes.ReadTheme"))

export const readTheme = Effect.fn(function* (path: string) {
  const allows = yield* CanRead
  if (!allows(path)) return yield* new ReadDenied({ path })
  return yield* ReadTheme({ path })
})
