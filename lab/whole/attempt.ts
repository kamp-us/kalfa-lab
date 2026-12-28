import assert from "node:assert/strict"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { Effect, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { InvalidNote, Notes, NotesLive, Target } from "../../examples/notes/whole/Notes.ts"
import { CanRead, Load, ReadDenied } from "../../examples/notes/whole/Theme.ts"
import { archive, save, search, undo } from "../../examples/notes/whole/caller.ts"
import { Unavailable } from "../../examples/desk/Undo.ts"

const [, , phase, selected] = process.argv
const trace = (...event: unknown[]) => appendFileSync("trace", JSON.stringify(event) + "\n")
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
  if (phase === "edit") {
    const text = "Check cart.ts"
    const invalid = yield* Effect.flip(save(host.client("blank"), " "))
    assert(invalid instanceof InvalidNote)
    trace("blank", invalid._tag, yield* view.active)
    const a = yield* save(host.client("007"), text)
    const b = yield* save(host.client("7"), text)
    trace("saved", a, b)
    const matches = yield* search(host.client("search"), "cart.ts")
    trace("matches", matches, yield* view.active)
    const note = selected === "first" ? a : b
    const first = yield* archive(host.client("archive"), note.id)
    trace("archive", first)
    const later = yield* save(host.client("later"), "Check login.ts")
    trace("later", later, yield* view.active)
    trace("undo", yield* undo(host.client("undo"), first.target))
    const again = yield* archive(host.client("again"), note.id)
    trace("again", again)
    writeFileSync("targets", JSON.stringify({ previous: first.target, current: again.target }))
    return
  }
  const { previous, current } = Schema.decodeUnknownSync(Schema.Struct({ previous: Target, current: Target }))(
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
  const stale = yield* Effect.flip(undo(host.client("stale"), previous))
  assert(stale instanceof Unavailable)
  trace("stale again", stale._tag, yield* view.active)
})).pipe(Effect.timeout("5 seconds")))
