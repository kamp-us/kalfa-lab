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

// Match each successful answer to its call and application before inspecting effects.
async function committed(journal: ReturnType<typeof memoryJournal>, plan: string[]) {
  const log = await journal.read('["Desk","log"]', 0)
  assert.equal(log._tag, "read")
  const records = log.entries.map(e => JSON.parse(e.record).record)
  const calls = records.filter(r => r.msg?._tag === "call").map(r => r.msg)
  const answers = records.filter(r => r.msg?._tag === "step_ok" || r.msg?._tag === "step_err")
  assert.deepEqual(calls.map(c => c.operation), plan)
  assert.equal(new Set(calls.map(c => c.id)).size, plan.length)
  assert.equal(answers.length, plan.length)
  return answers.map((a, i) => {
    const { id, operation, input } = a.msg.cmd
    assert.equal(a.msg._tag, "step_ok")
    assert.deepEqual({ id, operation, input },
      { id: calls[i].id, operation: calls[i].operation, input: calls[i].input })
    assert.equal(records.filter(r => r._tag === "applied" && r.sourceId === a.id).length, 1)
    return a.msg
  })
}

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
    const answers = await committed(journal, ["type", "save", "archive", "undoNotes", "type", "undoNotes"])
    assert.deepEqual(answers[3].cmd.input, { edit: 41 })
    assert.deepEqual(answers[5].cmd.input, { edit: 42 })
    assert.deepEqual(answers[3].value, { reply: "Changed", events: [], writes: {} })
    assert.deepEqual(answers.map(a => a.value.events), [
      [], [{ _tag: "event", name: "saved", data: milk }],
      [{ _tag: "event", name: "archived", data: { id: 7 } }],
      [], [], [{ _tag: "event", name: "undone", data: { edit: 42 } }],
    ])
  })

  test(`${name}: the second Undo Save puts bread back in the draft and keeps milk`, async () => {
    const journal = memoryJournal({ fenced: true })
    await run(Effect.gen(function* () {
      const host = yield* open(Desk, setup, journal)
      const me = host.client(), other = host.client()
      const first = yield* saveMilk(me)
      yield* other.operations.type("bread")
      const bread = { id: 8, text: "bread" }
      assert.deepEqual(yield* other.operations.save(), bread)
      const second = yield* button(me, "Undo Save")
      assert.equal(yield* first.run, "Changed")
      assert.deepEqual(yield* Effect.all(other.outputs), {
        active: [milk, bread], pins: [7, 8], draft: "", nextInNotes: ready("Save", 42),
      })
      assert.equal(yield* second.run, "Undone", "second button did not select edit 42")
      assert.deepEqual(yield* Effect.all(other.outputs), { ...saved, draft: "bread", nextInNotes: empty })
    }))
    const answers = await committed(journal, ["type", "save", "type", "save", "undoNotes", "undoNotes"])
    assert.deepEqual(answers.slice(4).map(a => a.cmd.input), [{ edit: 41 }, { edit: 42 }])
    assert.deepEqual(answers[4].value, { reply: "Changed", events: [], writes: {} })
    assert.deepEqual(answers[5].value.events, [{ _tag: "event", name: "undone", data: { edit: 42 } }])
  })

  test(`${name}: a retry recovers Undone, a new click on the same edit is Changed`, async () => {
    const journal = memoryJournal({ fenced: true })
    const start = open(Desk, setup, journal)
    const target = { edit: NotesEdit.make(41) }
    await run(Effect.gen(function* () {
      const host = yield* start
      const me = host.client(), other = host.client()
      yield* saveMilk(me)
      assert.deepEqual(yield* other.operations.search({ text: "ilk" }), [milk])
      assert.deepEqual(yield* Effect.flip(me.operations.save()), { _tag: "InvalidNote" })
      assert.deepEqual(yield* Effect.flip(other.operations.archive({ id: 9 })), { _tag: "NotActive", id: 9 })
      assert.deepEqual(yield* Effect.all(other.outputs), saved)
    }))
    await run(Effect.gen(function* () {
      const host = yield* start
      const me = host.client(), other = host.client()
      const held = yield* button(me, "Undo Save")
      const first = yield* button(host.client("undo-41"), "Undo Save")
      assert.equal(yield* first.run, "Undone")
      assert.deepEqual(yield* Effect.all(other.outputs), { active: [], pins: [], draft: "milk", nextInNotes: empty })
      assert.equal(yield* held.run, "Changed")
      const next = yield* other.operations.save()
      assert.deepEqual(next, { id: 8, text: "milk" })
      const current = yield* button(me, "Undo Save")
      assert.equal(current.label, held.label)
      assert.equal(yield* held.run, "Changed", "same label is not the same edit")
      assert.deepEqual(yield* Effect.all(other.outputs), {
        active: [next], pins: [8], draft: "", nextInNotes: ready("Save", 42),
      })
    }))
    const readLog = () => journal.read('["Desk","log"]', 0)
    const before = structuredClone(await readLog())
    assert.equal(before._tag, "read")
    const clicks = before.entries.map(e => JSON.parse(e.record).record.msg)
      .filter(m => m?._tag === "step_ok" && m.cmd.operation === "undoNotes")
    assert.deepEqual(clicks.map(c => c.cmd.input), [target, target, target])
    assert.equal(clicks[0].cmd.id, "undo-41")
    assert.equal(new Set(clicks.map(c => c.cmd.id)).size, 3)
    assert.deepEqual(clicks[0].value.events, [{ _tag: "event", name: "undone", data: target }])
    for (const click of clicks.slice(1)) {
      assert.deepEqual(click.value, { reply: "Changed", events: [], writes: {} })
    }
    await run(Effect.gen(function* () {
      const host = yield* start
      assert.equal(yield* host.client("undo-41").operations.undoNotes(target), "Undone")
      assert.deepEqual(yield* Effect.all(host.client().outputs), {
        active: [{ id: 8, text: "milk" }], pins: [8], draft: "", nextInNotes: ready("Save", 42),
      })
    }))
    assert.deepEqual(await readLog(), before, "a retry added journal work")
  })

  test(`${name}: a newer draft blocks an old Undo Save without losing the draft`, async () => {
    const journal = memoryJournal({ fenced: true })
    const observed = await run(Effect.gen(function* () {
      const host = yield* open(Desk, setup, journal)
      const me = host.client(), other = host.client()
      const held = yield* saveMilk(me)
      yield* other.operations.type("x")
      assert.deepEqual(yield* undoButton(me), { label: "Undo Save", reason: "Draft changed" })
      assert.equal(yield* held.run, "Blocked")
      assert.deepEqual(yield* Effect.all(other.outputs), {
        ...saved, draft: "x", nextInNotes: { _tag: "Blocked", of: "Save", reason: "Draft changed" },
      })
      yield* other.operations.type("")
      // Observe this policy choice without treating it as a required shortcut behavior.
      const result = yield* held.run
      console.log(`${name}: type x, erase it, press the held Undo Save: ${result}`)
      const view = yield* Effect.all(other.outputs)
      if (result === "Undone") {
        assert.deepEqual(view, { active: [], pins: [], draft: "milk", nextInNotes: empty })
      } else {
        assert.deepEqual(view.active, [milk])
        assert.deepEqual(view.pins, [7])
        assert.equal(view.draft, "")
      }
      return result
    }))
    const answers = await committed(journal, ["type", "save", "type", "undoNotes", "type", "undoNotes"])
    assert.deepEqual([answers[3].cmd.input, answers[5].cmd.input], [{ edit: 41 }, { edit: 41 }])
    assert.deepEqual(answers[3].value, { reply: "Blocked", events: [], writes: {} })
    assert.equal(answers[5].value.reply, observed)
    assert.deepEqual(answers[5].value.events, observed === "Undone"
      ? [{ _tag: "event", name: "undone", data: { edit: 41 } }] : [])
  })

  test(`${name}: Undo Archive restores the original order and matching pins after reopen`, async () => {
    const journal = memoryJournal({ fenced: true })
    const start = open(Desk, setup, journal)
    const bread = { id: 8, text: "bread" }
    await run(Effect.gen(function* () {
      const desk = (yield* start).client()
      yield* saveMilk(desk)
      yield* desk.operations.type("bread")
      assert.deepEqual(yield* desk.operations.save(), bread)
      yield* desk.operations.archive({ id: 7 })
      yield* desk.operations.type("new draft")
      assert.deepEqual(yield* Effect.all(desk.outputs), {
        active: [bread], pins: [8], draft: "new draft", nextInNotes: ready("Archive", 43),
      })
    }))
    await run(Effect.gen(function* () {
      const desk = (yield* start).client()
      const fresh = yield* button(desk, "Undo Archive")
      assert.equal(yield* fresh.run, "Undone")
      assert.deepEqual(yield* Effect.all(desk.outputs), {
        active: [milk, bread], pins: [7, 8], draft: "new draft", nextInNotes: empty,
      })
      assert.deepEqual(yield* desk.operations.search({ text: "" }), [milk, bread])
      assert.deepEqual(yield* desk.operations.save(), { id: 9, text: "new draft" })
      assert.deepEqual(yield* desk.outputs.nextInNotes, ready("Save", 44))
    }))
  })
}
