import { isDeepStrictEqual } from "node:util"
import { Effect, Option, Schema } from "effect"
import { Program } from "@kalfa/program"

const key = Schema.NonEmptyString
const delivery = Schema.Int.check(Schema.isGreaterThan(0))
const call = Schema.Struct({ id: key, operation: key, input: Schema.Json })
const outcome = {
  reply: Schema.Json,
  events: Schema.Array(Schema.Struct({ name: key, data: Schema.Json })),
}
const fact = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("call"), message: key, call }),
  Schema.Struct({ kind: Schema.Literal("issued"), source: key, delivery, call }),
  Schema.Struct({ kind: Schema.Literal("answer"), message: key, delivery, call, ...outcome }),
  Schema.Struct({ kind: Schema.Literal("applied"), source: key }),
])
const decodeFacts = Schema.decodeUnknownOption(Schema.Struct({ notebook: key, rows: Schema.Array(fact) }))

const completed = Schema.Struct({ ...call.fields, ...outcome })
const Report = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("unknown") }),
  Schema.Struct({ kind: Schema.Literal("found"), calls: Schema.Array(completed) }),
])
type Report = typeof Report.Type

export function reconstruct(target: string, facts: unknown): Report {
  const unknown = { kind: "unknown" } as const
  const decoded = decodeFacts(facts)
  if (Option.isNone(decoded) || decoded.value.notebook !== target) return unknown

  const { rows } = decoded.value
  const requests = rows.filter(row => row.kind === "call")
  const issued = new Map(rows.filter(row => row.kind === "issued").map(row => [row.source, row]))
  const answers = new Map(rows.filter(row => row.kind === "answer").map(row => [row.delivery, row]))
  const applied = new Set(rows.filter(row => row.kind === "applied").map(row => row.source))

  // Four distinct rows per request must exhaust the read, including any duplicate rows.
  const count = requests.length
  if (rows.length !== 4 * count || issued.size !== count || answers.size !== count || applied.size !== count) {
    return unknown
  }

  const ids = new Set<string>()
  const messages = new Set<string>()
  const calls: (typeof completed.Type)[] = []
  for (const { message, call } of requests) {
    const sent = issued.get(message)
    if (!sent || !isDeepStrictEqual(call, sent.call)) return unknown
    const answer = answers.get(sent.delivery)
    if (!answer || !isDeepStrictEqual(call, answer.call) || !applied.has(answer.message)) return unknown

    ids.add(call.id)
    messages.add(message)
    messages.add(answer.message)
    calls.push({ ...call, reply: answer.reply, events: answer.events })
  }
  if (ids.size !== count || messages.size !== 2 * count) return unknown
  return { kind: "found", calls }
}

export const History = Program.make("History", {
  args: {},
  operations: {},
  outputs: { current: Report },
  events: {},
})

export function using(target: string, read: Effect.Effect<unknown>) {
  return History.implement(() => Effect.succeed({
    operations: {},
    outputs: { current: Effect.map(read, facts => reconstruct(target, facts)) },
  }))
}
