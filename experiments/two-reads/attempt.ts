import assert from "node:assert/strict"
import { appendFileSync, readFileSync } from "node:fs"
import { Cause, Effect, Exit, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { Program, State } from "@kalfa/program"
import { open, Tool } from "@kalfa/program/lab"

const phase = process.argv[2]
const trace = (...event: unknown[]) => appendFileSync("trace", JSON.stringify(event) + "\n")
const Theme = Schema.Literals(["light", "dark"])
class NoTheme extends Schema.TaggedError<NoTheme>()("NoTheme", { path: Schema.String }) {}
class Denied extends Schema.TaggedError<Denied>()("Denied", {}) {}
const ReadTheme = Tool.make("ReadTheme", {
  parameters: Schema.Struct({ path: Schema.String }), success: Theme, error: NoTheme,
  execute: Effect.fn(function* ({ path }: { readonly path: string }) {
    trace("read", path)
    const theme = readFileSync(path, "utf8").split("\n").find(Schema.is(Theme))
    if (!theme) return yield* new NoTheme({ path })
    return theme
  }),
})
const Pair = Schema.Array(Schema.Literals(["light", "dark", "missing"]))
const Settings = Program.make("Settings", { args: {}, operations: {}, events: {}, outputs: { pair: Pair } })
const setup = Settings.implement(Effect.fn(function* () {
  const { pair } = yield* State.Struct({ pair: State.make(Pair, []) })
  const read = ReadTheme({ path: "theme.txt" })
  yield* Program.addInitializer(Effect.gen(function* () {
    for (const position of [1, 2]) {
      if (position === 2 && phase === "omit") break
      const allowed = position === 1 || phase !== "deny"
      trace("check", position, allowed)
      if (!allowed) return yield* new Denied()
      if (position === 2 && phase === "catch") {
        const exit = yield* Effect.exit(ReadTheme({ path: "other.txt" }))
        assert(Exit.isFailure(exit))
        assert.match(Cause.pretty(exit.cause), /Tool input changed/)
        trace("caught")
        break
      }
      const value = yield* read.pipe(Effect.catch(error => {
        assert(error instanceof NoTheme)
        trace("NoTheme", error.path)
        return Effect.succeed("missing" as const)
      }))
      yield* pair.update(values => [...values, value])
      trace("staged", yield* pair.get)
      if (position === 1 && phase === "first") process.exit(17)
      if (position === 2 && phase === "second") process.exit(18)
    }
  }))
  return { operations: {}, outputs: { pair: pair.get } }
}))

const journal = fileJournal("book", { fenced: true })
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const start = open(Settings, setup, {
    ...journal,
    appendFenced: async (key, rows, expected) => {
      const result = await journal.appendFenced(key, rows, expected)
      if (result._tag === "appended") {
        for (const row of rows) {
          const { snapshot } = JSON.parse(row)
          if (snapshot) trace("checkpoint", snapshot.through)
        }
      }
      return result
    },
  })
  if (phase === "deny") {
    assert((yield* Effect.flip(start)) instanceof Denied)
    return
  }
  if (phase === "omit" || phase === "catch") {
    const exit = yield* Effect.exit(start)
    assert(Exit.isFailure(exit))
    assert.match(Cause.pretty(exit.cause), /Saved Tool call missing/)
    return
  }
  const host = yield* start
  assert(phase === "finish" || phase === "reopen", "missed intended stop")
  const result = yield* Effect.promise(() => journal.read('["Settings","log"]', 0))
  assert.equal(result._tag, "read")
  const rows = result.entries.map(e => JSON.parse(e.record).record)
  const init = rows[0].owed[0].id
  assert.deepEqual(rows.filter(r => r._tag === "applied").map(r => JSON.parse(r.sourceId)), [
    ["answer", init, "part", 1], ["answer", init, "part", 2], ["answer", init, 0],
  ])
  assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), [init])
  trace("beforeOutput", result.entries.map(e => e.record))
  console.log(JSON.stringify(yield* host.client().outputs.pair))
})).pipe(Effect.timeout("5 seconds")))
