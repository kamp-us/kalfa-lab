import assert from "node:assert/strict"
import { Effect, Result, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive, type Notebook } from "../../examples/notes/find/Notes.ts"
import { expected, type Action, type Observation, type Plan } from "./contract.ts"

export type Implementation = typeof NotesLive
export const reference: Implementation = NotesLive

function invoke(client: Notebook, [op, arg]: Action): Effect.Effect<unknown, unknown> {
  switch (op) {
    case "save": return client.operations.save({ text: arg })
    case "search": return client.operations.search({ text: arg })
    case "archive": return client.operations.archive({ id: arg })
    case "active": return client.outputs.active
  }
}

// A host failure or malformed result isn't a detection, even on a faulty version.
export function readReply(op: Action[0], result: Result.Result<unknown, unknown>): Observation["reply"] {
  if (Result.isFailure(result)) {
    assert(op === "save" || op === "archive", "Unexpected failure")
    return Schema.decodeUnknownSync(Notes.operations[op].error, { onExcessProperty: "error" })(result.failure)
  }
  // Schema.Void decodes even an object to undefined. Check what the caller actually got.
  if (op === "archive") {
    assert.equal(result.success, undefined, "Archive success must return undefined")
    return null
  }
  const schema = op === "active" ? Notes.outputs.active : Notes.operations[op].success
  return Schema.decodeUnknownSync(schema, { onExcessProperty: "error" })(result.success)
}

export async function observe(plan: Plan, live: Implementation) {
  const journal = memoryJournal({ fenced: true })
  const observations: Observation[] = []
  const session = (from: number, end: number) => Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, live, journal)
    const reader = host.client()
    for (let i = from; i < end; i++) {
      const step = plan.steps[i]!
      assert(step[0] !== "reopen")
      const result = yield* Effect.result(invoke(host.client(String(i + 1)), step))
      const reply = readReply(step[0], result)
      const active = yield* reader.outputs.active
      observations.push(structuredClone({ outcome: result._tag, reply, active }))
    }
  }))
  const split = plan.steps.findIndex(([op]) => op === "reopen")
  await Effect.runPromise(Effect.gen(function* () {
    if (split >= 0) yield* session(0, split)
    yield* session(split + 1, plan.steps.length)
  }).pipe(Effect.timeout("5 seconds")))

  const log = await journal.read('["Notes","log"]', 0)
  assert.equal(log._tag, "read")
  const records = log.entries.map(e => JSON.parse(e.record).record)
  const calls = records.filter(r => r.msg?._tag === "call").map(r => r.msg)
  const answers = records.filter(r => ["step_ok", "step_err"].includes(r.msg?._tag))
  const commits = answers.map(({ id, msg }) => {
    assert.equal(records.filter(r => r._tag === "applied" && r.sourceId === id).length, 1)
    return { id: msg.cmd.id, operation: msg.cmd.operation, input: msg.cmd.input,
      result: msg._tag === "step_ok" ? msg.value : msg.error }
  })
  verifyRequests(plan, calls, commits)
  return { observations, commits }
}

type Request = { id: string; operation: string; input: unknown }
const request = ({ id, operation, input }: Request) => ({ id, operation, input })

// The journal can lose both halves of a request. Neither list proves the other complete.
export function verifyRequests(plan: Plan, calls: Request[], answers: Request[]) {
  const scheduled = expected(plan).commits.map(request)
  assert.deepEqual(calls.map(request), scheduled, "Recorded calls differ from plan")
  assert.deepEqual(answers.map(request), scheduled, "Applied answers differ from plan")
}
