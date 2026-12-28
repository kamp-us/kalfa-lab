import assert from "node:assert/strict"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { Effect, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive, Target } from "../../examples/notes/whole/Notes.ts"
import { archive, save, undo } from "../../examples/notes/whole/caller.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { Unavailable } from "../../examples/desk/Undo.ts"

const [, , phase, cut, selected] = process.argv
assert(cut === "before" || cut === "after")
const trace = (...event: unknown[]) => appendFileSync("trace", JSON.stringify(event) + "\n")
const replacement = phase === "replacement"
const base = fileJournal(replacement ? "other" : "book", { fenced: true })
const records = Effect.promise(async () => {
  const log = await base.read('["Notes","log"]', 0)
  assert.equal(log._tag, "read")
  return log.entries.map(e => e.record)
})

// Count entry into the operation, not the number of visits to the client or journal.
const counted = Notes.implement(env => Effect.map(NotesLive(env), live => ({
  outputs: live.outputs,
  operations: {
    ...live.operations,
    archive: Effect.fn(function* (input: { readonly id: number }) {
      trace("handler", input.id)
      return yield* live.operations.archive(input)
    }),
  },
})))
const start = open(Notes, counted, {
  ...base,
  appendFenced: async (stream, rows, expected) => {
    if (phase === "lose" && rows.some(line => {
      const msg = JSON.parse(line).record.msg
      return msg?._tag === "step_ok" && msg.cmd.id === "007"
    })) {
      // The parent observes this write. The caller only gets OutcomeUnknown.
      const receipt = cut === "after" ? await base.appendFenced(stream, rows, expected) : undefined
      trace("attempted", rows, receipt?._tag ?? "not written")
      return { _tag: "journal_io", operation: "append", uncertain: cut === "after", message: cut }
    }
    return base.appendFenced(stream, rows, expected)
  },
}).pipe(
  Effect.provideService(CanRead, () => true),
  Effect.provideService(Load, path => { trace("reader", path); return "dark" }),
)
const Pending = Schema.Struct({
  note: Schema.Int,
  pending: Schema.TaggedStruct("OutcomeUnknown", { notebook: Schema.NonEmptyString, id: Schema.NonEmptyString }),
})

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  trace("start", yield* records)
  const host = yield* start
  trace("ready", yield* records)
  const active = host.client().outputs.active
  trace("open", yield* active)
  if (phase === "lose" || replacement) {
    const text = replacement ? "Other notebook" : "Check cart.ts"
    const a = yield* save(host.client("a"), text)
    const b = yield* save(host.client("b"), text)
    const note = selected === "7" ? a.id : b.id
    if (selected === "8") {
      const prior = yield* archive(host.client("prior"), a.id)
      trace("prior", prior, yield* undo(host.client("prior undo"), prior.target))
    }
    if (!replacement) {
      const pending = yield* Effect.flip(archive(host.client("007"), note))
      assert.equal(pending._tag, "OutcomeUnknown")
      writeFileSync("pending", JSON.stringify({ note, pending }))
      trace("uncertain", pending)
      return
    }
  }
  if (phase === "second") {
    const [remaining] = yield* active
    assert(remaining)
    const next = yield* archive(host.client("7"), remaining.id)
    writeFileSync("second", JSON.stringify(next.target))
    trace("second", next)
    return
  }
  // Decode the first editor's saved uncertainty, without a target.
  const { pending, note } = Schema.decodeUnknownSync(Pending)(JSON.parse(readFileSync("pending", "utf8")))
  const lookup = host.recover(pending).operations.archive
  if (replacement) {
    // Once the ID exists, even an accidental resubmission can look harmless.
    const attempt = Effect.match(lookup({ id: note }), {
      onSuccess: target => ({ target }), onFailure: error => ({ error }),
    })
    trace("beforeMissing", yield* records)
    trace("missing", yield* attempt, yield* active, yield* records)
    trace("collision", yield* archive(host.client("007"), note))
    trace("beforeCollisionLookup", yield* records)
    trace("unresolved", yield* attempt, yield* active)
    return
  }
  if (phase === "recover") {
    trace("wrong input", yield* Effect.flip(lookup({ id: note === 7 ? 8 : 7 })))
    const target = yield* lookup({ id: note })
    trace("found", target, yield* active, yield* records)
    trace("first undo", yield* undo(host.client("first undo"), target))
    return
  }
  assert.equal(phase, "repeat")
  const original = yield* lookup({ id: note })
  trace("found again", original, yield* active, yield* records)
  const stale = yield* Effect.flip(undo(host.client("stale"), original))
  assert(stale instanceof Unavailable)
  trace("stale", stale._tag, yield* active)
  const second = Schema.decodeUnknownSync(Target)(JSON.parse(readFileSync("second", "utf8")))
  trace("second undo", yield* undo(host.client("second undo"), second))
})).pipe(Effect.timeout("5 seconds")))
