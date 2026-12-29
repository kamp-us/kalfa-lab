import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { Effect } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "../../examples/notes/whole/Notes.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { saved } from "./Save.laws.ts"

const id = process.argv[2]!
const journal = fileJournal("book", { fenced: true })
const stream = JSON.stringify([Notes.name, "log"])
const events: unknown[] = []
let handlerReply: unknown
// Count real handler entries separately. Don't infer attempts from saved answers.
const watched = Notes.implement(env => Effect.gen(function* () {
  const handlers = yield* NotesLive({ ...env, emit: (name, data) =>
    Effect.tap(env.emit(name, data), () => Effect.sync(() => { events.push({ name, data }) })) })
  return { ...handlers, operations: { ...handlers.operations, save: Effect.fn(function* (input: { text: string }) {
    appendFileSync("entries", "save\n")
    const note = yield* handlers.operations.save(input)
    handlerReply = structuredClone(note)
    return note
  }) } }
}))

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Notes, watched, journal).pipe(
    Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => "dark"),
  )
  const birth = yield* Effect.promise(() => journal.read(stream, 0))
  assert.equal(birth._tag, "read")
  const notebook = JSON.parse(birth.entries[0]!.record).record.state.notebook
  const input = { text: "milk" }
  const reply = yield* host.client(id).operations.save(input)
  const receipt = { id, operation: "save", input, reply }
  assert.equal(saved(receipt, { ...receipt, reply: handlerReply, events }), "pass")
  appendFileSync("receipts", JSON.stringify({ notebook, receipt }) + "\n")
  if (id === "007") process.exit(17) // abrupt exit after the first reply, not mid-Save
  const before = yield* Effect.promise(() => journal.read(stream, 0))
  assert.deepEqual(yield* host.client("007").operations.save(input), { id: 7, text: "milk" })
  assert.deepEqual(yield* Effect.promise(() => journal.read(stream, 0)), before)
})))
