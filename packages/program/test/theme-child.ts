import assert from "node:assert/strict"
import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Cause, Effect, Exit, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { Program, State } from "@kalfa/program"
import { open, Tool } from "@kalfa/program/lab"
import { CanRead, Load, ReadDenied } from "./Reader.ts"

const [, , dir, phase] = process.argv
assert(dir && phase)
const trace = (event: unknown) => appendFileSync(join(dir, "trace"), JSON.stringify(event) + "\n")
const journal = fileJournal(join(dir, "book"), { fenced: true })
const Theme = Schema.Literals(["light", "dark"])
class NoTheme extends Schema.TaggedError<NoTheme>()("NoTheme", { path: Schema.String }) {}

const ReadTheme = Tool.make("ReadTheme", {
  parameters: Schema.Struct({ path: Schema.String }), success: Theme, error: NoTheme,
  execute: Effect.fn(function* ({ path }: { readonly path: string }) {
    const load = yield* Load
    const theme = load(path).find(Schema.is(Theme))
    if (!theme) return yield* new NoTheme({ path })
    return theme
  }),
})

const Settings = Program.make("Settings", { args: {}, operations: {}, events: {}, outputs: { theme: Theme } })
const setup = Settings.implement(Effect.fn(function* () {
  const { theme } = yield* State.Struct({ theme: State.make(Theme, "light") })
  yield* Program.addInitializer(Effect.gen(function* () {
    const path = phase === "changed" ? "other.txt" : "theme.txt"
    const allows = yield* CanRead
    if (!allows(path)) return yield* new ReadDenied({ path })
    const read = ReadTheme({ path })
    const value = yield* read.pipe(Effect.catch(error => {
      assert(error instanceof NoTheme)
      trace(["NoTheme", error.path])
      return Effect.succeed("light" as const)
    }))
    yield* theme.set(value)
    trace(["staged", yield* theme.get])
    if (phase === "stage") process.exit(19)
    if (phase === "twice") yield* read
  }))
  return { operations: {}, outputs: { theme: theme.get } }
}))

const start = open(Settings, setup, {
  ...journal,
  appendFenced: async (key, rows, expected) => {
    const answer = rows.some(row => JSON.parse(row).record.msg?._tag === "tool_answer")
    if (answer && phase === "before") process.exit(17)
    if (answer && (phase === "reject" || phase === "lost")) {
      const lost = phase === "lost"
      if (lost) assert.equal((await journal.appendFenced(key, rows, expected))._tag, "appended")
      trace(["append", phase])
      return { _tag: "journal_io", operation: "append", uncertain: lost, message: phase }
    }
    const result = await journal.appendFenced(key, rows, expected)
    if (answer && phase === "after" && result._tag === "appended") process.exit(18)
    return result
  },
}).pipe(
  Effect.provideService(CanRead, path => {
    trace(["check", path, phase !== "deny"])
    return phase !== "deny"
  }),
  Effect.provideService(Load, path => {
    trace(["read", path])
    return readFileSync(join(dir, path), "utf8").split("\n")
  }),
)

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  if (phase === "reject" || phase === "lost") {
    const error = yield* Effect.flip(start)
    assert.equal(error._tag, "StoreFailed")
    assert.equal(error.operation, "save")
    return
  }
  if (phase === "deny") {
    const error = yield* Effect.flip(start)
    assert(error instanceof ReadDenied)
    assert.equal(error.path, "theme.txt")
    return
  }
  if (phase === "changed" || phase === "twice") {
    const exit = yield* Effect.exit(start)
    assert(Exit.isFailure(exit))
    const defect = Cause.findDefect(exit.cause)
    assert.equal(defect._tag, "Success")
    assert.match(String(defect.success), phase === "changed" ? /Tool input changed/ : /Only one Tool call/)
    return
  }
  const host = yield* start
  assert.equal(phase, "open", "missed the intended interruption")
  const log = yield* Effect.promise(() => journal.read('["Settings","log"]', 0))
  assert.equal(log._tag, "read")
  const rows = log.entries.map(e => JSON.parse(e.record).record)
  const init = rows[0].owed[0].id
  assert.deepEqual(rows.filter(r => r._tag === "applied").map(r => JSON.parse(r.sourceId)), [
    ["answer", init, "part", 1], ["answer", init, 0],
  ])
  assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), [init])
  console.log(yield* host.client().outputs.theme)
})).pipe(Effect.timeout("5 seconds")))
