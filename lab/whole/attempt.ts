import assert from "node:assert/strict"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { Cause, Effect, Exit, Schema, Tracer } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { InvalidNote, NotActive, Notes, NotesLive, Target } from "../../examples/notes/whole/Notes.ts"
import { CanRead, Load, NoTheme, ReadDenied } from "../../examples/notes/whole/Theme.ts"
import { archive, save, search, undo } from "../../examples/notes/whole/caller.ts"
import { Unavailable } from "../../examples/desk/Undo.ts"

const [, , phase, selected] = process.argv
const trace = (...event: unknown[]) => appendFileSync("trace", JSON.stringify(event) + "\n")
// A saved answer can return without touching the file. Observe the Tool itself.
const tracer = Tracer.make({
  span(options) {
    const span = new Tracer.NativeSpan(options)
    if (options.name === "Notes.ReadTheme") {
      trace("invoke")
      const end = span.end.bind(span)
      span.end = (time, exit) => {
        if (Exit.isSuccess(exit)) trace("returned", exit.value)
        else {
          const error = Cause.squash(exit.cause)
          trace("failed", error instanceof NoTheme && Cause.hasFails(exit.cause), error instanceof NoTheme && error.path)
        }
        end(time, exit)
      }
    }
    return span
  },
})
const journal = fileJournal("book", { fenced: true })
const records = Effect.promise(async () => {
  const result = await journal.read('["Notes","log"]', 0)
  assert.equal(result._tag, "read")
  return result.entries.map(entry => entry.record)
})
const start = open(Notes, NotesLive, {
  ...journal,
  appendFenced: async (stream, batch, expected) => {
    const result = await journal.appendFenced(stream, batch, expected)
    if (phase === "stop" && result._tag === "appended" &&
      batch.some(line => JSON.parse(line).record.msg?._tag === "tool_answer")) process.exit(17)
    return result
  },
}).pipe(
  Effect.withTracer(tracer),
  Effect.provideService(CanRead, path => {
    trace("check", path)
    return phase !== "deny"
  }),
  Effect.provideService(Load, path => {
    trace("reader", path)
    return readFileSync(path, "utf8")
  }),
)

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  trace("start", yield* records)
  if (phase === "deny") {
    const error = yield* Effect.flip(start)
    assert(error instanceof ReadDenied)
    trace("denied", error.path)
    return
  }
  const host = yield* start
  trace("beforeClient", yield* records)
  const view = host.client().outputs
  trace("open", yield* view.theme, yield* view.active)
  const blank = Effect.gen(function* () {
    const error = yield* Effect.flip(save(host.client("blank"), " "))
    assert(error instanceof InvalidNote)
    trace("blank", error._tag, yield* view.active)
  })
  const absent = (id: number) => Effect.gen(function* () {
    const result = yield* Effect.result(archive(host.client("absent"), id))
    assert.equal(result._tag, "Failure", `the same note ${id} was archived twice`)
    assert(result.failure instanceof NotActive)
    trace("absent", result.failure.id, yield* view.active)
  })
  if (phase === "edit") {
    const text = "Check cart.ts"
    yield* blank
    const a = yield* save(host.client("007"), text)
    const b = yield* save(host.client("7"), text)
    trace("saved", a, b)
    const matches = yield* search(host.client("search"), "cart.ts")
    trace("matches", matches, yield* view.active)
    const note = selected === "first" ? a : b
    const first = yield* archive(host.client("archive"), note.id)
    trace("archive", first)
    yield* absent(note.id)
    const later = yield* save(host.client("later"), "Check login.ts")
    trace("later", later, yield* view.active)
    trace("undo", yield* undo(host.client("undo"), first.target))
    const again = yield* archive(host.client("again"), note.id)
    trace("again", again)
    writeFileSync("targets", JSON.stringify({ id: note.id, previous: first.target, current: again.target }))
    return
  }
  const { id, previous, current } = Schema.decodeUnknownSync(Schema.Struct({ id: Schema.Int, previous: Target, current: Target }))(
    JSON.parse(readFileSync("targets", "utf8")),
  )
  if (phase === "retry") {
    trace("retry", yield* undo(host.client("undo"), previous))
    trace("old search", yield* search(host.client("search"), "cart.ts"), yield* view.active)
    trace("afterRetries", yield* records)
    trace("fresh search", yield* search(host.client("now"), "cart.ts"), yield* view.active)
    const error = yield* Effect.flip(undo(host.client("stale"), previous))
    assert(error instanceof Unavailable)
    trace("stale", error._tag, yield* view.active)
    trace("current", yield* undo(host.client("current"), current))
    return
  }
  assert.equal(phase, "reopen")
  yield* blank
  yield* absent(id)
  const stale = yield* Effect.flip(undo(host.client("stale"), previous))
  assert(stale instanceof Unavailable)
  trace("stale again", stale._tag, yield* view.active)
})).pipe(Effect.timeout("5 seconds")))
