import assert from "node:assert/strict"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Effect } from "effect"
import { Notes, NotesLive, type Notebook } from "./Notes.ts"
import { saveMilk } from "./caller.ts"

const seven = { id: 7, text: "milk" }
const eight = { id: 8, text: "milk" }
const journal = memoryJournal({ fenced: true })
const save = Effect.gen(function* () {
  const host = yield* open(Notes, NotesLive, journal)
  const a: Notebook = host.client()
  const b = host.client()
  const active = b.outputs.active
  assert.deepEqual(yield* active, [])
  const first = yield* saveMilk(a)
  assert.equal(first, 7)
  assert.deepEqual(yield* active, [seven])
  const blank = yield* Effect.flip(b.operations.save({ text: "  " }))
  assert.deepEqual(blank, { _tag: "InvalidNote" })
  assert.deepEqual(yield* active, [seven])
  const second = yield* saveMilk(b)
  assert.equal(second, 8)
  assert.deepEqual(yield* a.outputs.active, [seven, eight])
  console.log("Save:", first, blank._tag, second)
})
await Effect.runPromise(Effect.scoped(save).pipe(Effect.timeout("5 seconds")))
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Notes, NotesLive, journal)
  assert.deepEqual(yield* host.client().outputs.active, [seven, eight])
})))
