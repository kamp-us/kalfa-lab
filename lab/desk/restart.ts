// The parent keeps the two request IDs. The recovering process gets no note data.
import assert from "node:assert/strict"
import { Effect } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { ArchiveEdit, Desk, DeskLive } from "../../examples/desk/Desk.ts"
import { Manual } from "./manual.ts"

const [, , name, dir, phase] = process.argv
assert(dir && (name === "manual" || name === "library") && (phase === "stop" || phase === "recover"))
const journal = fileJournal(dir, { fenced: true })
const milk = { id: 7, text: "milk" }
const original = { edit: ArchiveEdit.make(41) }
const read = () => journal.read('["Desk","log"]', 0)
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Desk, name === "manual" ? Manual : DeskLive, {
    ...journal,
    appendFenced: async (stream, batch, expected) => {
      const saved = await journal.appendFenced(stream, batch, expected)
      if (phase === "stop" && batch.some(line => {
        const msg = JSON.parse(line).record.msg
        return msg?._tag === "step_ok" && msg.cmd.id === "undo"
      })) {
        assert.equal(saved._tag, "appended")
        process.exit(17)
      }
      return saved
    },
  })
  const reader = host.client()
  const archive = host.client("archive").operations.archive({ id: 7 })
  const undo = host.client("undo").operations.undoArchive(original)
  if (phase === "stop") {
    assert.deepEqual(yield* reader.operations.save({ text: "milk" }), milk)
    assert.deepEqual(yield* archive, original)
    assert.deepEqual(yield* reader.outputs.active, [])
    yield* undo
    assert.fail("missed the Undo answer")
  }
  assert.deepEqual(yield* reader.outputs.active, [milk])
  const before = structuredClone(yield* Effect.promise(read))
  assert.equal(before._tag, "read")
  const records = before.entries.map(line => JSON.parse(line.record).record)
  const calls = records.filter(r => r.msg?._tag === "call")
  assert.deepEqual(calls.map(c => c.msg.operation), ["save", "archive", "undoArchive"])
  assert.deepEqual(calls[2].msg.input, original)
  const answers = records.filter(r => r.msg?._tag === "step_ok" || r.msg?._tag === "step_err")
  assert.deepEqual(answers.map(a => a.msg.cmd.id), calls.map(c => c.msg.id))
  assert.deepEqual(answers.map(a => a.msg.value.events), [
    [{ _tag: "event", name: "saved", data: milk }],
    [{ _tag: "event", name: "archived", data: { id: 7 } }],
    [{ _tag: "event", name: "restored", data: milk }],
  ])
  assert.equal(records.filter(r => r._tag === "applied" && r.sourceId === answers[2].id).length, 1)
  assert.deepEqual(yield* archive, original)
  assert.deepEqual(yield* undo, milk)
  assert.deepEqual(yield* Effect.promise(read), before)
  assert.deepEqual(yield* reader.outputs.active, [milk])
  assert.deepEqual(yield* Effect.flip(reader.operations.undoArchive(original)), { _tag: "Unavailable" })
  assert.deepEqual(yield* reader.operations.archive({ id: 7 }), { edit: 42 })
})).pipe(Effect.timeout("5 seconds")))
