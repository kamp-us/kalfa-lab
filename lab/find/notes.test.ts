import assert from "node:assert/strict"
import test from "node:test"
import { Effect } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "../../examples/notes/find/Notes.ts"

test("Find leaves active intact. Reopen keeps Archive and the original search answer.", async () => {
  const cart = { id: 7, text: "cart" }, login = { id: 8, text: "login" }
  const journal = memoryJournal({ fenced: true })
  const start = open(Notes, NotesLive, journal)
  const run = <A, E, R>(job: Effect.Effect<A, E, R>) => Effect.scoped(job).pipe(Effect.timeout("5 seconds"))
  await Effect.runPromise(run(Effect.gen(function* () {
    const host = yield* start
    const editor = host.client().operations
    const reader = host.client()
    assert.deepEqual(yield* editor.save({ text: "cart" }), cart)
    assert.deepEqual(yield* editor.save({ text: "login" }), login)
    const me = host.client("search")
    assert.deepEqual(yield* me.operations.find({ text: "login" }), [login])
    assert.deepEqual(yield* reader.outputs.active, [cart, login])
    assert.equal(yield* host.client("edit").operations.archive({ id: 8 }), undefined)
    assert.deepEqual(yield* reader.outputs.active, [cart])
  })))
  await Effect.runPromise(run(Effect.gen(function* () {
    const host = yield* start
    const fresh = host.client()
    assert.deepEqual(yield* fresh.outputs.active, [cart])
    assert.deepEqual(yield* host.client("search").operations.find({ text: "login" }), [login])
    assert.deepEqual(yield* fresh.operations.find({ text: "login" }), [])
    assert.equal(yield* host.client("edit").operations.archive({ id: 8 }), undefined)
    assert.deepEqual(yield* Effect.flip(fresh.operations.archive({ id: 8 })), { _tag: "NotActive", id: 8 })
    assert.deepEqual(yield* fresh.operations.save({ text: "login" }), { id: 9, text: "login" })
  })))
})
