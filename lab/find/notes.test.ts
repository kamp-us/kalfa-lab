import assert from "node:assert/strict"
import test from "node:test"
import { Effect } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive, NotActive } from "../../examples/notes/find/Notes.ts"

test("search returns all matches while active keeps the whole list", async () => {
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, NotesLive, memoryJournal({ fenced: true }))
    const { save, search } = host.client().operations
    const reader = host.client()
    const milk = yield* save({ text: "milk" })
    const bread = yield* save({ text: "bread" })
    const tea = yield* save({ text: "milk tea" })
    assert.deepEqual(yield* search({ text: "milk" }), [milk, tea])
    assert.deepEqual(yield* reader.outputs.active, [milk, bread, tea])
  })).pipe(Effect.timeout("5 seconds")))
})

test("Search leaves active intact. Reopen keeps Archive and the original search answer.", async () => {
  const cart = { id: 7, text: "cart" }, login = { id: 8, text: "login" }
  const journal = memoryJournal({ fenced: true })
  const start = open(Notes, NotesLive, journal)
  const run = <A, E>(job: Effect.Effect<A, E, import("effect").Scope.Scope>) =>
    Effect.runPromise(Effect.scoped(job).pipe(Effect.timeout("5 seconds")))
  await run(Effect.gen(function* () {
    const host = yield* start
    const editor = host.client().operations
    const reader = host.client()
    assert.deepEqual(yield* editor.save({ text: "cart" }), cart)
    assert.deepEqual(yield* editor.save({ text: "login" }), login)
    const me = host.client("search")
    assert.deepEqual(yield* me.operations.search({ text: "login" }), [login])
    assert.deepEqual(yield* reader.outputs.active, [cart, login])
    assert.equal(yield* host.client("edit").operations.archive({ id: 8 }), undefined)
    assert.deepEqual(yield* reader.outputs.active, [cart])
  }))
  await run(Effect.gen(function* () {
    const host = yield* start
    const fresh = host.client()
    assert.deepEqual(yield* fresh.outputs.active, [cart])
    assert.deepEqual(yield* host.client("search").operations.search({ text: "login" }), [login])
    assert.deepEqual(yield* fresh.operations.search({ text: "login" }), [])
    assert.equal(yield* host.client("edit").operations.archive({ id: 8 }), undefined)
    assert.deepEqual(yield* Effect.flip(fresh.operations.archive({ id: 8 })), new NotActive({ id: 8 }))
    assert.deepEqual(yield* fresh.operations.save({ text: "login" }), { id: 9, text: "login" })
  }))

  // Inspect the real tea journal separately from the simulated reader deliveries.
  const log = await journal.read(JSON.stringify(["Notes", "log"]), 0)
  assert.equal(log._tag, "read")
  const records = log.entries.map(row => JSON.parse(row.record).record)
  const calls = records.filter(r => r.msg?._tag === "call")
  const answers = records.filter(r => ["step_ok", "step_err"].includes(r.msg?._tag))
  const applied = new Set(records.filter(r => r._tag === "applied").map(r => r.sourceId))
  assert.deepEqual(calls.map(r => r.msg.operation), ["save", "save", "search", "archive", "search", "archive", "save"])
  assert.deepEqual(answers.map(r => r.msg.cmd.id), calls.map(r => r.msg.id))
  assert(answers.every(r => applied.has(r.id)))
  const searches = answers.filter(r => r.msg.cmd.operation === "search")
  assert.deepEqual(searches.map(r => r.msg.value), [
    { writes: {}, events: [], reply: [login] },
    { writes: {}, events: [], reply: [] },
  ])
  const edits = answers.filter(r => r.msg.cmd.operation === "archive")
  assert.deepEqual(edits.map(r => r.msg._tag), ["step_ok", "step_err"])
  assert.deepEqual(edits[0].msg.value.events, [{ _tag: "event", name: "archived", data: { id: 8 } }])
})
