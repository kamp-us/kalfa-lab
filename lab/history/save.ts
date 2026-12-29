import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { Effect } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "../../examples/notes/whole/Notes.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { saved } from "./Save.laws.ts"
import { observe, observeSave } from "./live.ts"

const id = process.argv[2]!
const misroute = process.argv[3] === "misroute"
const journal = fileJournal("book", { fenced: true })
const stream = JSON.stringify([Notes.name, "log"])
const events: unknown[] = []
let observation: ReturnType<typeof observeSave>["observation"]
// Count real handler entries separately. Don't infer attempts from saved answers.
const watched = Notes.implement(env => Effect.gen(function* () {
  const handlers = yield* NotesLive({ ...env, emit: observe(env.emit, events) })
  const save = observeSave(handlers.operations.save, () => appendFileSync("entries", "save\n"))
  observation = save.observation
  // Fault in the test harness only: substitute rice on the way into the observed handler.
  const run = misroute ? () => save.run({ text: "rice" }) : save.run
  return { ...handlers, operations: { ...handlers.operations, save: run } }
}))

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Notes, watched, journal).pipe(
    Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => "dark"),
  )
  const birth = yield* Effect.promise(() => journal.read(stream, 0))
  assert.equal(birth._tag, "read")
  const notebook = JSON.parse(birth.entries[0]!.record).record.state.notebook
  const input = { text: "milk" }
  const reply = yield* host.client(id).operations.save(structuredClone(input))
  const receipt = { id, operation: "save", input, reply }
  const verdict = saved(receipt, { id, operation: "save", ...observation(), events })
  if (misroute) {
    assert.equal(reply.text, "rice")
    assert.equal(verdict, "fail")
    return
  }
  assert.equal(verdict, "pass")
  appendFileSync("receipts", JSON.stringify({ notebook, receipt }) + "\n")
  if (id === "007") process.exit(17) // abrupt exit after the first reply, not mid-Save
  const before = yield* Effect.promise(() => journal.read(stream, 0))
  assert.deepEqual(yield* host.client("007").operations.save(input), { id: 7, text: "milk" })
  assert.deepEqual(yield* Effect.promise(() => journal.read(stream, 0)), before)
})))
