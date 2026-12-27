import assert from "node:assert/strict"
import { isDeepStrictEqual as same } from "node:util"
import { Effect, Result, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "../../examples/notes/Notes.ts"
import { expected, type Observation } from "../save/rules.ts"

// Answers are data, never code. The worker chooses both inputs and expected results.
const call = Schema.Tuple([Schema.NonEmptyString, Schema.String])
const save = Notes.operations.save
const reply = Schema.Union([save.success, save.error,
  Schema.TaggedStruct("RequestConflict", { id: Schema.NonEmptyString })])
const Plan = Schema.Struct({
  events: Schema.Boolean, outputs: Schema.Boolean,
  calls: Schema.Tuple([call, call, call]),
  expect: Schema.Tuple([reply, reply, reply]),
})
type Plan = typeof Plan.Type
const decode = Schema.decodeUnknownSync(Plan, { onExcessProperty: "error" })

// Check the Effect outcome before reducing a result to the worker's reply format.
export function referenceReply<A, E>(result: Result.Result<A, E>, want: Observation) {
  assert.equal(result._tag, want.outcome, `Wrong reference Save outcome: expected ${want.outcome}, got ${result._tag}`)
  const value = Result.isSuccess(result) ? result.success : result.failure
  assert.deepEqual(value, want.reply)
  return structuredClone(value)
}

async function observe(plan: Plan) {
  const want = expected(plan.calls)
  const journal = memoryJournal({ fenced: true })
  const { args, operations } = Notes
  const outputs = plan.outputs ? Notes.outputs : {}
  const project = (h: Program.Handlers<typeof Notes>) => ({
    operations: h.operations, outputs: plan.outputs ? h.outputs : {},
  })
  const enabled = Program.make("Notes", { args, operations, outputs, events: Notes.events })
  const silent = Program.make("Notes", { args, operations, outputs, events: {} })
  const withEvents = enabled.implement(env => Effect.map(NotesLive(env), project))
  const withoutEvents = silent.implement(() => Effect.map(NotesLive({ args, emit: () => Effect.void }), project))
  const session = (...steps: (0 | 1 | 2)[]) => Effect.scoped(Effect.gen(function* () {
    const host = plan.events ? yield* open(enabled, withEvents, journal) : yield* open(silent, withoutEvents, journal)
    const rows = []
    for (const step of steps) {
      const [id, text] = plan.calls[step]
      const client = host.client(id)
      assert.deepEqual(Object.keys(client.outputs), plan.outputs ? ["active"] : [])
      const result = yield* Effect.result(client.operations.save({ text }))
      rows.push(referenceReply(result, want[step]!))
    }
    return rows
  }))
  const rows = await Effect.runPromise(Effect.gen(function* () {
    const start = yield* session(0, 1)
    return [...start, ...yield* session(2)]
  }).pipe(Effect.timeout("5 seconds")))

  // Check the order again after joining the two sessions.
  assert.deepEqual(rows, want.map(row => row.reply))
  const log = await journal.read('["Notes","log"]', 0)
  assert.equal(log._tag, "read")
  const entries = log.entries.map(e => JSON.parse(e.record).record)
  const applied = new Set(entries.filter(r => r._tag === "applied").map(r => r.sourceId))
  const changes = entries.filter(r => r.msg?._tag === "step_ok" && applied.has(r.id))
  const notes = want[2]!.active
  assert.deepEqual(changes.map(r => r.msg.value.writes['["notes"]']), notes.map((_, i) => notes.slice(0, i + 1)))
  assert.deepEqual(changes.map(r => r.msg.value.writes['["ids"]']), notes.map(note => note.id + 1),
    "Wrong next ID in committed Save")
  assert.deepEqual(changes.map(r => r.msg.value.events), notes.map(data =>
    plan.events ? [{ _tag: "event", name: "saved", data }] : []))
  return rows
}

// Replay the same notebook through five local deliveries. Only replies can differ.
export async function grade(answer: string) {
  let plan: Plan
  try {
    plan = decode(JSON.parse(answer))
  } catch {
    return { kind: "invalid" } as const
  }
  const rows = await observe(plan)
  const copy = rows.map(r => "_tag" in r ? { ...r } : { text: r.text, id: r.id })
  const accepts = (received: unknown[]) => same(plan.expect, received)
  if (!accepts(rows) || !accepts(copy)) return { kind: "false alarm" } as const

  const swapped = rows.slice(), latest = rows.slice()
  const gated = rows.map((r, i) => plan.events || "_tag" in r ? r :
    { _tag: "ReplyUnreadable", id: plan.calls[i]![0] })
  const successes = rows.flatMap((note, step) => "_tag" in note ? [] : [{ step, note }])
  const first = successes[0]
  const second = successes.find(({ note }) => note.id !== first?.note.id)
  if (first && second) {
    swapped[first.step] = second.note
    swapped[second.step] = first.note
    // Only A, B, retry A can return B in place of A's earlier successful reply.
    if (first.step === 0 && second.step === 1 && same(plan.calls[0], plan.calls[2])) {
      latest[2] = second.note
    }
  }
  const variants = { gated, swapped, latest }
  return { kind: "scored", caught: Object.entries(variants)
    .filter(([, replies]) => !accepts(replies)).map(([name]) => name) } as const
}
