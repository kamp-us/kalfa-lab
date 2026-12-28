import assert from "node:assert/strict"
import test from "node:test"
import { Effect } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive, InvalidNote } from "../../examples/notes/whole/Notes.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { refusedSave } from "./Notes.laws.ts"
import { inspect, judge, noEvent, onFailure, unchanged } from "./law.ts"

if (false) {
  // @ts-expect-error no check would pass every refusal
  onFailure(Notes, "save", "InvalidNote")
  // @ts-expect-error Archive, not Save, can return NotActive
  onFailure(Notes, "save", "NotActive", unchanged("active"))
  // @ts-expect-error saved is an event
  onFailure(Notes, "save", "InvalidNote", unchanged("saved"))
  // @ts-expect-error active is an output
  onFailure(Notes, "save", "InvalidNote", noEvent("active"))
}

// One fresh Save at a time. Don't infer events from the reply or the current list.
const record = Effect.fn(function* () {
  const journal = memoryJournal({ fenced: true })
  const host = yield* open(Notes, NotesLive, journal).pipe(
    Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => "dark"),
  )
  const { operation } = inspect(refusedSave)
  const active = host.client().outputs.active
  const records = []
  for (const [i, text] of [" ", "cart.ts", "login.ts", "\t"].entries()) {
    const id = `request-${i}`
    const input = { text }
    const before = { active: yield* active }
    const save = host.client(id).operations[operation]
    const result = yield* Effect.result(save(input))
    const after = { active: yield* active }
    const outcome = result._tag === "Failure"
      ? { kind: "failure", error: { _tag: result.failure._tag } }
      : { kind: "success", value: result.success }
    if (result._tag === "Failure") assert(result.failure instanceof InvalidNote)
    const log = yield* Effect.promise(() => journal.read('["Notes","log"]', 0))
    assert.equal(log._tag, "read")
    const rows = log.entries.map(entry => JSON.parse(entry.record).record)
    const answers = rows.filter(r => r._tag === "message" && r.msg.cmd?.id === id)
    assert.equal(answers.length, 1)
    const { id: source, msg } = answers[0]
    assert.equal(rows.filter(r => r._tag === "applied" && r.sourceId === source).length, 1)
    assert.deepEqual([msg.cmd.operation, msg.cmd.input], [operation, input])
    assert.equal(msg._tag, result._tag === "Failure" ? "step_err" : "step_ok")
    const answer = msg._tag === "step_err" ? msg.error : msg.value
    assert.deepEqual(answer.reply, outcome.error ?? outcome.value)
    // A declined answer in the current Lab omits events. A missing answer isn't an empty list.
    const events = msg._tag === "step_err" && !Object.hasOwn(answer, "events") ? [] : answer.events
    assert(Array.isArray(events))
    const call = { operation, input, outcome, before, after, events }
    assert.equal(judge(refusedSave, call), text.trim() ? "skip" : "pass")
    records.push(JSON.stringify(call))
  }
  return records
})

test("change just the selected output or event, not the observation", () => {
  // Synthetic recording. These alternatives probe the helpers, not new Notes requirements.
  const seen = {
    operation: "save", input: { text: " " }, outcome: { kind: "failure", error: { _tag: "InvalidNote" } },
    before: { active: [], theme: "dark" }, after: { active: [], theme: "light" },
    events: [{ name: "archived", data: { id: 7 } }],
  }
  const theme = onFailure(Notes, "save", "InvalidNote", unchanged("theme"), noEvent("saved"))
  const archived = onFailure(Notes, "save", "InvalidNote", unchanged("active"), noEvent("archived"))
  assert.equal(judge(refusedSave, seen), "pass")
  assert.equal(judge(theme, seen), "fail")
  assert.equal(judge(archived, seen), "fail")
})

const replay = (saved: string) => judge(refusedSave, JSON.parse(saved))

test("the same Notes law checks a live call and its recording without reopening Notes", async () => {
  const plan = inspect(refusedSave)
  assert.equal(plan.input, Notes.operations.save.input)
  assert.deepEqual([plan.operation, plan.failure, plan.outputs, plan.events],
    ["save", "InvalidNote", ["active"], ["saved"]])
  const saved = await Effect.runPromise(Effect.scoped(record()))
  assert.deepEqual(saved.map(replay), ["pass", "skip", "skip", "pass"])
  const empty = JSON.parse(saved[0]!)
  const events = JSON.parse(saved[1]!).events
  assert.deepEqual(events, [{ _tag: "event", name: "saved", data: { id: 7, text: "cart.ts" } }])
  assert.equal(judge(refusedSave, { ...empty, events }), "fail")
  assert.equal(judge(refusedSave, { ...empty, events: undefined }), "inconclusive")
  const last = JSON.parse(saved[3]!)
  const [cart, login] = last.before.active
  assert.deepEqual([cart.text, login.text], ["cart.ts", "login.ts"])
  const after = { active: [{ ...cart, text: "changed" }, login] }
  const archived = { name: "archived", data: { id: 7 } }
  assert.equal(judge(refusedSave, { ...last, events: [archived] }), "pass")
  assert.equal(judge(refusedSave, { ...last, events: [archived, ...events] }), "fail")
  assert.equal(judge(refusedSave, { ...last, events: [null] }), "inconclusive")
  assert.equal(judge(refusedSave, { ...last, after, events: [{ name: "saved" }] }), "inconclusive")
  assert.equal(judge(refusedSave, { ...last, outcome: { kind: "success", value: cart } }), "skip")
  const rowsOnly = onFailure(Notes, "save", "InvalidNote", unchanged("active"))
  const eventsOnly = onFailure(Notes, "save", "InvalidNote", noEvent("saved"))
  assert.deepEqual(inspect(rowsOnly).events, [])
  assert.deepEqual(inspect(eventsOnly).outputs, [])
  // A judge hard-coded to both promises would reject two legal cases below.
  for (const [change, rows, recorded] of [
    [{ after }, "fail", "pass"],
    [{ after: { active: [cart, { ...login, id: 12 }] } }, "fail", "pass"],
    [{ after: { active: [login, cart] } }, "fail", "pass"],
    [{ events }, "pass", "fail"],
    [{ events, after }, "fail", "fail"],
  ] as const) {
    const observation = { ...last, ...change }
    assert.equal(judge(rowsOnly, observation), rows)
    assert.equal(judge(eventsOnly, observation), recorded)
    assert.equal(replay(JSON.stringify(observation)), "fail")
  }
  for (const missing of ["before", "after", "events", "outcome"]) {
    assert.equal(replay(JSON.stringify({ ...last, [missing]: undefined })), "inconclusive")
  }
})
