import { isDeepStrictEqual } from "node:util"
import { Effect, Option, Schema } from "effect"
import { Program } from "@kalfa/program"

const key = Schema.NonEmptyString
const delivery = Schema.Int.check(Schema.isGreaterThan(0))
const call = Schema.Struct({ id: key, operation: key, input: Schema.Json })
const success = {
  reply: Schema.Json,
  events: Schema.Array(Schema.Struct({ name: key, data: Schema.Json })),
}
const fact = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("call"), message: key, call }),
  Schema.Struct({ kind: Schema.Literal("issued"), source: key, delivery, call }),
  Schema.Struct({ kind: Schema.Literal("answer"), message: key, delivery, call, ...success }),
  Schema.Struct({ kind: Schema.Literal("refusal"), message: key, delivery, call, reply: Schema.Json }),
  Schema.Struct({ kind: Schema.Literal("applied"), source: key }),
])
const decodeFacts = Schema.decodeUnknownOption(Schema.Struct({ notebook: key, rows: Schema.Array(fact) }))
const outcome = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("success"), ...success }),
  Schema.Struct({ kind: Schema.Literal("refusal"), reply: Schema.Json }),
  Schema.Struct({ kind: Schema.Literal("unanswered") }),
])
const observed = Schema.Struct({ ...call.fields, outcome })
const completed = Schema.Struct({ ...call.fields, ...success })
const Unknown = Schema.Struct({ kind: Schema.Literal("unknown") })
const found = { kind: Schema.Literal("found") }
const Outcomes = Schema.Union([Unknown, Schema.Struct({ ...found, notebook: key, calls: Schema.Array(observed) })])
const Report = Schema.Union([Unknown, Schema.Struct({ ...found, calls: Schema.Array(completed) })])
const unknown = Object.freeze({ kind: "unknown" } as const)

export function outcomes(target: string, facts: unknown): typeof Outcomes.Type {
  const decoded = decodeFacts(facts)
  if (Option.isNone(decoded) || decoded.value.notebook !== target) return unknown

  const { rows } = decoded.value
  const requests = rows.filter(row => row.kind === "call")
  const issued = new Map(rows.filter(row => row.kind === "issued").map(row => [row.source, row]))
  const answers = new Map(rows.filter(row => row.kind === "answer" || row.kind === "refusal")
    .map(row => [row.delivery, row]))
  const applied = new Set(rows.filter(row => row.kind === "applied").map(row => row.source))

  // Count before consuming the links. A Map or Set alone would hide duplicates.
  if (rows.length !== requests.length + issued.size + answers.size + applied.size) return unknown
  const ids = new Set<string>()
  const messages = new Set<string>()
  const deliveries = new Set<number>()
  const calls: (typeof observed.Type)[] = []
  for (const { message, call } of requests) {
    const sent = issued.get(message)
    if (!sent || !isDeepStrictEqual(call, sent.call) || deliveries.has(sent.delivery)) return unknown
    if (ids.has(call.id) || messages.has(message)) return unknown
    issued.delete(message)
    deliveries.add(sent.delivery)
    ids.add(call.id)
    messages.add(message)

    const answer = answers.get(sent.delivery)
    if (!answer) {
      calls.push({ ...call, outcome: { kind: "unanswered" } })
      continue
    }
    if (!isDeepStrictEqual(call, answer.call) || messages.has(answer.message) || !applied.delete(answer.message)) {
      return unknown
    }
    messages.add(answer.message)
    answers.delete(sent.delivery)
    calls.push({ ...call, outcome: answer.kind === "answer"
      ? { kind: "success", reply: answer.reply, events: answer.events }
      : { kind: "refusal", reply: answer.reply } })
  }
  if (issued.size || answers.size || applied.size) return unknown
  return { kind: "found", notebook: decoded.value.notebook, calls }
}

// The original reader promises a complete list of successes. Never omit a neighbor.
export function reconstruct(target: string, facts: unknown): typeof Report.Type {
  const read = outcomes(target, facts)
  if (read.kind === "unknown") return read
  const calls: (typeof completed.Type)[] = []
  for (const { outcome, ...call } of read.calls) {
    if (outcome.kind !== "success") return unknown
    calls.push({ ...call, reply: outcome.reply, events: outcome.events })
  }
  return { kind: "found", calls }
}

export const History = Program.make("History", {
  args: {},
  operations: {},
  outputs: { current: Report, outcomes: Outcomes },
  events: {},
})

export function using(target: string, read: Effect.Effect<unknown>) {
  return History.implement(() => Effect.succeed({
    operations: {},
    outputs: {
      current: Effect.map(read, facts => reconstruct(target, facts)),
      outcomes: Effect.map(read, facts => outcomes(target, facts)),
    },
  }))
}
