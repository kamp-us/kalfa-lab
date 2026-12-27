import { appendFileSync, readFileSync } from "node:fs"
import { Cause, Effect, Exit, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { Program, State } from "@kalfa/program"
import { open, Tool } from "@kalfa/program/lab"

const [, , mode, setting, stop] = process.argv
const trace = (...event: unknown[]) => appendFileSync("trace", JSON.stringify(event) + "\n")
const Theme = Schema.Literals(["light", "dark", "blue"])
const spec = {
  parameters: Schema.Struct({ path: Schema.String }), success: Theme, error: Schema.Never,
  execute: Effect.fn(function* ({ path }: { readonly path: string }) {
    trace("read", path)
    return yield* Effect.sync(() => Schema.decodeUnknownSync(Theme)(readFileSync(path, "utf8")))
  }),
}
const read = Tool.make("ReadTheme", spec)({ path: "theme.txt" })
const preview = mode === "named" ? Tool.make("PreviewTheme", spec)({ path: "theme.txt" }) : read
const Role = Schema.Literals(["cover", "preview", "final"])
const Pages = Schema.Array(Schema.Struct({ role: Role, theme: Theme }))
const Book = Program.make("Book", { args: {}, operations: {}, events: {}, outputs: { pages: Pages } })
const setup = Book.implement(Effect.fn(function* () {
  const { pages } = yield* State.Struct({ pages: State.make(Pages, []) })
  const page = (role: typeof Role.Type, load: typeof read) => Effect.gen(function* () {
    trace("ask", role)
    const theme = yield* load
    trace("received", role, theme)
    yield* pages.update(list => [...list, { role, theme }])
    trace("stage", yield* pages.get)
    if (role === stop) process.exit(17)
  })
  yield* Program.addInitializer(Effect.gen(function* () {
    yield* page("cover", read)
    if (setting === "on") yield* page("preview", preview)
    yield* page("final", read)
  }))
  return { operations: {}, outputs: { pages: pages.get } }
}))

const journal = fileJournal("book", { fenced: true })
async function records() {
  const log = await journal.read('["Book","log"]', 0)
  if (log._tag !== "read") throw new Error("Missing book journal")
  return log.entries.map(e => e.record)
}
trace("start", mode, setting, await records())
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const result = yield* Effect.exit(open(Book, setup, journal))
  if (Exit.isFailure(result)) {
    const defect = Cause.squash(result.cause)
    if (Cause.hasFails(result.cause) || !Cause.hasDies(result.cause) || !(defect instanceof Error)) throw defect
    trace("refused", defect.message)
    return
  }
  trace("beforeOutput", yield* Effect.promise(records))
  console.log(JSON.stringify(yield* result.value.client().outputs.pages))
})).pipe(Effect.timeout("5 seconds")))
