import { appendFileSync, readFileSync } from "node:fs"
import { Cause, Effect, Exit, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { Program, State } from "@kalfa/program"
import { open, Tool } from "@kalfa/program/lab"

const [, , denied, stop] = process.argv
const trace = (...event: unknown[]) => appendFileSync("trace", JSON.stringify(event) + "\n")
const Theme = Schema.Literals(["light", "dark", "blue"])
const Preferences = Schema.Struct({ cover: Theme, preview: Schema.Boolean })
const Role = Schema.Literals(["preview", "final"])
class Denied extends Schema.TaggedError<Denied>()("Denied", { role: Role }) {}

// Observe the request on arrival, even if the file doesn't exist or nobody uses its answer.
function load(path: string) {
  trace("reader", path)
  return readFileSync(path, "utf8")
}
const parameters = Schema.Struct({ path: Schema.String })
const ReadPreferences = Tool.make("ReadPreferences", {
  parameters, success: Preferences, error: Schema.Never,
  execute: ({ path }) => Effect.sync(() => Schema.decodeUnknownSync(Preferences)(JSON.parse(load(path)))),
})
const ReadTheme = Tool.make("ReadTheme", {
  parameters, success: Theme, error: Schema.Never,
  execute: ({ path }) => Effect.sync(() => Schema.decodeUnknownSync(Theme)(load(path))),
})
const check = (role: typeof Role.Type) => Effect.gen(function* () {
  trace("permission", role, denied !== role)
  if (denied === role) return yield* new Denied({ role })
})

const Pages = Schema.Array(Schema.Struct({ role: Schema.Literals(["cover", "preview", "final"]), theme: Theme }))
const Book = Program.make("Book", { args: {}, operations: {}, events: {}, outputs: { pages: Pages } })
const setup = Book.implement(Effect.fn(function* () {
  const { pages } = yield* State.Struct({ pages: State.make(Pages, []) })
  // Instrument the Effect itself. A saved result never reaches the file reader.
  const read = ReadTheme({ path: "theme.txt" }).pipe(
    Effect.tap(theme => Effect.sync(() => trace("returned", theme))),
  )
  const page = (role: typeof Role.Type) => Effect.gen(function* () {
    yield* check(role)
    trace("ask", role)
    const theme = yield* read
    trace("received", role, theme)
    yield* pages.update(list => [...list, { role, theme }])
    trace("stage", yield* pages.get)
    if (stop === "theme") process.exit(18)
  })
  yield* Program.addInitializer(Effect.gen(function* () {
    const preferences = yield* ReadPreferences({ path: "preferences.json" })
    trace("choice", preferences)
    yield* pages.set([{ role: "cover", theme: preferences.cover }])
    trace("stage", yield* pages.get)
    if (stop === "settings") process.exit(17)
    if (preferences.preview) yield* page("preview")
    yield* page("final")
  }))
  return { operations: {}, outputs: { pages: pages.get } }
}))

const journal = fileJournal("book", { fenced: true })
async function records() {
  const log = await journal.read('["Book","log"]', 0)
  if (log._tag !== "read") throw new Error("Missing book journal")
  return log.entries.map(e => e.record)
}
trace("start", await records())
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const result = yield* Effect.exit(open(Book, setup, journal))
  if (Exit.isFailure(result)) {
    const error = Cause.squash(result.cause)
    if (!(error instanceof Denied) || !Cause.hasFails(result.cause) || Cause.hasDies(result.cause)) throw error
    trace("denied", error.role)
    return
  }
  trace("beforeOutput", yield* Effect.promise(records))
  console.log(JSON.stringify(yield* result.value.client().outputs.pages))
})).pipe(Effect.timeout("5 seconds")))
