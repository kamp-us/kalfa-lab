import { appendFileSync, readFileSync } from "node:fs"
import { Cause, Effect, Exit, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { StoreFailed } from "@kampus/tea/effect"
import { Program, State } from "@kalfa/program"
import { open, Tool } from "@kalfa/program/lab"

const phase = process.argv[2]
const trace = (...event: unknown[]) => appendFileSync("trace", JSON.stringify(event) + "\n")
const Theme = Schema.Literals(["light", "dark"])
class NoTheme extends Schema.TaggedError<NoTheme>()("NoTheme", { path: Schema.String }) {}
class Denied extends Schema.TaggedError<Denied>()("Denied", { position: Schema.Number }) {}
const ReadTheme = Tool.make("ReadTheme", {
  parameters: Schema.Struct({ path: Schema.String }), success: Theme, error: NoTheme,
  execute: Effect.fn(function* ({ path }: { readonly path: string }) {
    trace("read", path)
    const theme = readFileSync(path, "utf8").split("\n").find(Schema.is(Theme))
    if (!theme) return yield* new NoTheme({ path })
    return theme
  }),
})
const Themes = Schema.Array(Schema.Literals(["light", "dark", "missing"]))
const Settings = Program.make("Settings", { args: {}, operations: {}, events: {}, outputs: { themes: Themes } })
const setup = Settings.implement(Effect.fn(function* () {
  const { themes } = yield* State.Struct({ themes: State.make(Themes, []) })
  const read = ReadTheme({ path: "theme.txt" })
  yield* Program.addInitializer(Effect.gen(function* () {
    for (const position of [1, 2, 3]) {
      const allowed = position !== 3 || phase !== "deny"
      trace("check", position, allowed)
      if (!allowed) return yield* new Denied({ position })
      const theme = yield* read.pipe(Effect.catch(error => {
        trace("missing", error instanceof NoTheme, error.path)
        return Effect.succeed("missing" as const)
      }))
      yield* themes.update(list => [...list, theme])
      trace("stage", yield* themes.get)
      if (phase === "first" && position === 1) process.exit(17)
      if (phase === "third" && position === 3) process.exit(19)
    }
  }))
  return { operations: {}, outputs: { themes: themes.get } }
}))

const journal = fileJournal("book", { fenced: true })
const result = await Effect.runPromiseExit(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Settings, setup, {
    ...journal,
    async appendFenced(key, lines, expected) {
      const frames = lines.map(line => JSON.parse(line))
      const second = frames.find(f => f.record.msg?._tag === "tool_answer" && JSON.parse(f.record.id).at(-1) === 2)
      if (second) {
        trace("attempt", second.record.id, second.record.msg)
        if (phase === "before") process.exit(18)
      }
      const receipt = await journal.appendFenced(key, lines, expected)
      if (second) {
        trace("receipt", receipt._tag)
        if (phase === "after") process.exit(18)
        if (phase === "lost") return { _tag: "journal_io", operation: "append", uncertain: true, message: "lost" }
      }
      return receipt
    },
  })
  const log = yield* Effect.promise(() => journal.read('["Settings","log"]', 0))
  if (log._tag !== "read") throw new Error("Missing log before output")
  trace("beforeOutput", log.entries.map(e => e.record))
  return yield* host.client().outputs.themes
})).pipe(Effect.timeout("5 seconds")))
if (Exit.isSuccess(result)) console.log(JSON.stringify(result.value))
else {
  const error = Cause.squash(result.cause)
  if (!Cause.hasFails(result.cause) || Cause.hasDies(result.cause)) throw error
  if (error instanceof Denied) trace("denied", error.position)
  else if (error instanceof StoreFailed) trace("storage", error.operation)
  else throw error
}
