import assert from "node:assert/strict"
import { memoryJournal } from "@kampus/tea/mem"
import type { FencedJournal } from "@kampus/tea/persistence"
import { open } from "@kalfa/program/lab"
import { Effect, Result } from "effect"
import { Notes, NotesLive } from "./Notes.ts"
import { saveMilk } from "./caller.ts"

const id = "one-save"
const note = { id: 7, text: "milk" }
const key = JSON.stringify(["Notes", "log"])
// Same six cuts as experiments/notes-save/packed/failures.ts, on tea 0.44.
// Expected first answer and independent storage counts before reopening.
const cases = [
  ["before input",        "NotAccepted",    0, 0, 0],
  ["before answer",       "OutcomeUnknown", 1, 0, 0],
  ["lost answer ack",     "OutcomeUnknown", 1, 1, 0],
  ["lost apply ack",      7,                1, 1, 1],
  ["before confirmation", 7,                1, 1, 1],
  ["unreadable",          "OutcomeUnknown", 1, 1, 1],
] as const
type Cut = typeof cases[number][0]

// The caller sees only this driver. The observer reads the untouched store directly.
function storage(cut: Cut) {
  const base = memoryJournal({ fenced: true })
  let hit = 0, readErrors = 0
  let answerId: string | undefined
  const journal: FencedJournal = {
    ...base,
    read: async (...args) => {
      if (cut === "unreadable" && hit) {
        readErrors++
        return { _tag: "journal_io", operation: "read", uncertain: false, message: "offline" }
      }
      return base.read(...args)
    },
    appendFenced: async (stream, rows, expected) => {
      const batch = rows.map(row => JSON.parse(row).record)
      const answer = batch.find(r => r.msg?._tag === "step_ok" && r.msg.cmd.id === id)
      if (answer) answerId = answer.id
      const input = batch.some(r => r.msg?._tag === "call" && r.msg.id === id)
      const apply = answerId && batch.some(r => r._tag === "applied" && r.sourceId === answerId)
      const confirm = batch.some(r => r._tag === "confirmed")
      const before = (cut === "before input" && input) || (cut === "before answer" && answer) ||
        (cut === "before confirmation" && confirm)
      const after = (cut === "lost answer ack" && answer) ||
        ((cut === "lost apply ack" || cut === "unreadable") && apply)
      const append = () => base.appendFenced(stream, rows, expected)
      if (hit || stream !== key || (!before && !after)) return append()
      hit++
      if (after) assert.equal((await append())._tag, "appended")
      return { _tag: "journal_io", operation: "append", uncertain: !!after, message: cut }
    },
  }
  const snapshot = Effect.promise(async () => {
    const log = await base.read(key, 0)
    assert.equal(log._tag, "read")
    return structuredClone(log.entries)
  })
  const inspect = Effect.map(snapshot, entries => {
    const rows = entries.map(e => JSON.parse(e.record).record)
    const answers = rows.filter(r => r.msg?._tag === "step_ok" || r.msg?._tag === "step_err")
    for (const { msg } of answers) {
      assert.equal(msg.cmd.id, id)
      assert.deepEqual(msg.value?.reply, note)
      assert.deepEqual(msg.value.writes, { '["ids"]': 8, '["notes"]': [note] })
      assert.deepEqual(msg.value?.events, [{ _tag: "event", name: "saved", data: note }])
    }
    return {
      inputs: rows.filter(r => r.msg?._tag === "call").length,
      answers: answers.length,
      applied: rows.filter(r => r._tag === "applied" && answers.some(a => a.id === r.sourceId)).length,
      confirmed: rows.filter(r => r._tag === "confirmed").length,
    }
  })
  return { base, journal, inspect, snapshot, hits: () => ({hit, readErrors}) }
}

for (const [cut, expected, inputs, answers, applied] of cases) {
  const store = storage(cut)
  let runs = 0
  const counted = Notes.implement(env => Effect.map(NotesLive(env), live => ({
    outputs: live.outputs,
    operations: { save: Effect.fn(function* (input: { readonly text: string }) {
      runs++
      const result = yield* live.operations.save(input)
      // A saved answer must beat a contradictory return on replay.
      return runs > 1 && cut !== "before answer" ? { ...result, id: 999 } : result
    }) },
  })))
  const run = <A, E>(work: Effect.Effect<A, E, import("effect").Scope.Scope>) =>
    Effect.runPromise(Effect.scoped(work).pipe(Effect.timeout("5 seconds")))
  const outcome = await run(Effect.gen(function* () {
    const host = yield* open(Notes, counted, store.journal)
    const result = yield* Effect.result(saveMilk(host.client(id)))
    assert.equal(runs, inputs, `handler runs before retry: ${cut}`)
    if (Result.isSuccess(result)) {
      const prior = yield* store.snapshot
      assert.equal(yield* saveMilk(host.client(id)), result.success)
      assert.deepEqual(yield* store.snapshot, prior)
      return result.success
    }
    assert("id" in result.failure)
    assert.equal(result.failure.id, id)
    if (result.failure._tag === "OutcomeUnknown") {
      // A stopped host cannot turn an accepted request into a known rejection.
      const prior = yield* store.snapshot
      assert.deepEqual(yield* Effect.flip(saveMilk(host.client(id))), result.failure)
      const changed = yield* Effect.flip(host.recover(result.failure).operations.save({ text: "rice" }))
      assert.deepEqual(changed, cut === "unreadable" ? result.failure : { _tag: "RequestConflict", id }, cut)
      assert.deepEqual(yield* store.snapshot, prior)
    }
    return result.failure
  }))
  const first = typeof outcome === "number" ? outcome : outcome._tag
  const pending = typeof outcome === "object" && outcome._tag === "OutcomeUnknown" ? outcome : undefined
  const before = await Effect.runPromise(store.inspect)
  const initially = runs
  assert.equal(first, expected)
  assert.deepEqual(before, { inputs, answers, applied, confirmed: 0 })
  assert.equal(initially, inputs)
  assert.equal(store.hits().hit, 1)
  if (cut === "unreadable") assert(store.hits().readErrors > 0)
  if (pending) await run(Effect.gen(function* () {
    // A replacement with the same name and no history must not recreate the note.
    const other = memoryJournal({ fenced: true })
    const replacement = yield* open(Notes, NotesLive, other)
    const untouched = yield* Effect.promise(() => other.read(key, 0))
    assert.equal(untouched._tag, "read")
    const result = yield* Effect.flip(replacement.recover(pending).operations.save({ text: "milk" }))
    assert.deepEqual(result, pending)
    assert.deepEqual(yield* Effect.promise(() => other.read(key, 0)), untouched)
    // The same call ID and payload may even exist in that other history.
    yield* replacement.client().operations.save({ text: "bread" })
    assert.equal(yield* saveMilk(replacement.client(id)), 8)
    const populated = yield* Effect.promise(() => other.read(key, 0))
    assert.equal(populated._tag, "read")
    assert.deepEqual(yield* Effect.flip(replacement.recover(pending).operations.save({ text: "milk" })), pending)
    assert.deepEqual(yield* Effect.promise(() => other.read(key, 0)), populated)
  }))
  const after = await run(Effect.gen(function* () {
    const host = yield* open(Notes, counted, store.base)
    // Observe recovery before a caller arrives. Retrying must not create the missing work.
    const list = yield* host.client().outputs.active
    const reopened = yield* store.snapshot
    assert.equal(runs, inputs + (cut === "before answer" ? 1 : 0), `handler runs before lookup: ${cut}`)
    assert.deepEqual(list, cut === "before input" ? [] : [note])
    if (pending) {
      const lookup = host.recover(pending).operations.save
      assert.deepEqual(yield* lookup({ text: "milk" }), note)
      assert.equal((yield* Effect.flip(lookup({ text: "rice" })))._tag, "RequestConflict")
    } else if (cut !== "before input") assert.equal(yield* saveMilk(host.client(id)), 7)
    assert.deepEqual(yield* store.snapshot, reopened)
    return yield* store.inspect
  }))
  assert.deepEqual(after, { inputs, answers: inputs, applied: inputs, confirmed: inputs })
  assert.equal(runs, inputs + (cut === "before answer" ? 1 : 0))
  console.log(cut, first, `handler runs: ${runs}, applied: ${after.applied}`)
}
