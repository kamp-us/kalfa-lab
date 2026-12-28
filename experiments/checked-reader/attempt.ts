import { appendFileSync, readFileSync } from "node:fs"
import { Cause, Effect, Exit, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { Program, State } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { CanRead, Load, NoTheme, Observe, ReadDenied, read } from "./Reader.ts"

const [, , deny, stop] = process.argv
const trace = (...event: unknown[]) => appendFileSync("trace", JSON.stringify(event) + "\n")
const Pages = Schema.Array(Schema.Struct({ role: Schema.Literals(["preview", "final"]), theme: Schema.String }))
const Book = Program.make("Book", { args: {}, operations: {}, events: {}, outputs: { pages: Pages } })
const setup = Book.implement(Effect.fn(function* () {
  const { pages } = yield* State.Struct({ pages: State.make(Pages, []) })
  const source = read("theme.txt")
  for (const role of ["preview", "final"] as const) {
    yield* Program.addInitializer(Effect.gen(function* () {
      trace("begin", role, yield* pages.get)
      const theme = yield* source.pipe(Effect.catchTag("NoTheme", error => {
        trace("caught", role, error instanceof NoTheme, error.path)
        return Effect.succeed(`${role} default`)
      }))
      trace("used", role, theme)
      yield* pages.update(list => [...list, { role, theme }])
      trace("stage", yield* pages.get)
      if (stop === role) process.exit(17)
    }))
  }
  return { operations: {}, outputs: { pages: pages.get } }
}))

const journal = fileJournal("book", { fenced: true })
async function records() {
  const log = await journal.read('["Book","log"]', 0)
  if (log._tag !== "read") throw new Error("Missing book journal")
  return log.entries.map(e => e.record)
}
let check = 0
trace("start", await records())
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const result = yield* Effect.exit(open(Book, setup, journal))
  if (Exit.isFailure(result)) {
    const error = Cause.squash(result.cause)
    if (!(error instanceof ReadDenied) || !Cause.hasFails(result.cause) || Cause.hasDies(result.cause)) throw error
    trace("denied", error.path)
    return
  }
  trace("beforeOutput", yield* Effect.promise(records))
  console.log(JSON.stringify(yield* result.value.client().outputs.pages))
})).pipe(
  Effect.provideService(Observe, trace),
  Effect.provideService(CanRead, path => {
    const allowed = ++check !== Number(deny)
    trace("permission", path, check, allowed)
    return allowed
  }),
  Effect.provideService(Load, path => {
    trace("reader", path)
    return readFileSync(path, "utf8")
  }),
  Effect.timeout("5 seconds"),
))
