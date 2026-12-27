import assert from "node:assert/strict"
import test from "node:test"
import { Effect, Schema, type Scope } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import type { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { Desk, DeskLive, NotesEdit } from "../../examples/desk/Desk.ts"
import { undoButton } from "../../examples/desk/button.ts"
import { Manual } from "./manual.ts"

type Client = Program.Client<typeof Desk>
const DraftEdit = Schema.Int.pipe(Schema.brand("DraftEdit"))
function wrongTarget(desk: Client) {
  // @ts-expect-error plain numbers cannot select a Notes edit
  desk.operations.undoNotes({ edit: 41 })
  // @ts-expect-error a draft edit does not belong to Notes
  desk.operations.undoNotes({ edit: DraftEdit.make(41) })
  // @ts-expect-error no implicit latest
  desk.operations.undoNotes({})
  // @ts-expect-error restoring rows is not a client capability
  desk.operations.restoreRows([])
}

const milk = { id: 7, text: "milk" }
const ready = (of: string, edit: number) => ({ _tag: "Ready", of, edit })
const empty = { _tag: "Empty" }
const saved = { active: [milk], pins: [7], draft: "", nextInNotes: ready("Save", 41) }
const archived = { active: [], pins: [], draft: "", nextInNotes: ready("Archive", 42) }
const run = <A, E>(job: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(job).pipe(Effect.timeout("5 seconds")))
const button = Effect.fn(function* (client: Client, label: string) {
  const held = yield* undoButton(client)
  assert(held && "run" in held)
  assert.equal(held.label, label)
  return held
})
const saveMilk = Effect.fn(function* (client: Client) {
  assert.equal(yield* undoButton(client), null)
  yield* client.operations.type("milk")
  assert.deepEqual(yield* client.operations.save(), milk)
  return yield* button(client, "Undo Save")
})

for (const [name, setup] of [["manual", Manual], ["library", DeskLive]] as const) {
  test(`${name}: a held Undo Save cannot undo someone else's Archive`, async () => {
    const journal = memoryJournal({ fenced: true })
    await run(Effect.gen(function* () {
      const host = yield* open(Desk, setup, journal)
      const me = host.client(), other = host.client()
      const held = yield* saveMilk(me)
      assert.deepEqual(yield* Effect.all(other.outputs), saved)
      yield* other.operations.archive({ id: 7 })
      assert.deepEqual(yield* Effect.all(me.outputs), archived)
      assert.equal(yield* held.run, "Changed", "stale button undid the wrong edit")
      assert.deepEqual(yield* Effect.all(other.outputs), archived)
      const fresh = yield* button(me, "Undo Archive")
      yield* other.operations.type("new draft")
      assert.equal(yield* fresh.run, "Undone")
      assert.deepEqual(yield* Effect.all(other.outputs), { ...saved, draft: "new draft", nextInNotes: empty })
    }))
    const log = await journal.read('["Desk","log"]', 0)
    assert.equal(log._tag, "read")
    const records = log.entries.map(e => JSON.parse(e.record).record)
    const calls = records.filter(r => r.msg?._tag === "call").map(r => r.msg)
    const answers = records.filter(r => r.msg?._tag === "step_ok")
    assert.deepEqual(calls.map(c => c.operation), ["type", "save", "archive", "undoNotes", "type", "undoNotes"])
    assert.deepEqual(calls.filter(c => c.operation === "undoNotes").map(c => c.input), [{ edit: 41 }, { edit: 42 }])
    assert.deepEqual(answers.map(a => a.msg.cmd.id), calls.map(c => c.id))
    for (const a of answers) assert.equal(records.filter(r => r._tag === "applied" && r.sourceId === a.id).length, 1)
    assert.deepEqual(answers[3].msg.value, { reply: "Changed", events: [], writes: {} })
    assert.deepEqual(answers.flatMap(a => a.msg.value.events), [
      { _tag: "event", name: "saved", data: milk },
      { _tag: "event", name: "archived", data: { id: 7 } },
      { _tag: "event", name: "undone", data: { edit: 42 } },
    ])
  })
}
