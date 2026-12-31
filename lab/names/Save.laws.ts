import { isDeepStrictEqual } from 'node:util'
import { Schema } from 'effect'
import { Flow } from './Flow.ts'

const key = Schema.NonEmptyString
const addresses = Schema.Record(Schema.String, key)
// Preparing a Save does not imply that Notes will accept the text.
const preparation = Flow.operations.prepare.success
const { id, text } = preparation.fields
const call = Schema.Struct({ id, text })
const planSchema = Schema.Struct({
  prepared: Schema.Array(Schema.Struct({ ...preparation.fields, flow: key })),
  sent: Schema.Array(key),
})
const observations = Schema.Struct({
  flows: addresses,
  books: addresses,
  prepared: Schema.Record(Schema.String, Schema.Array(preparation)),
  received: Schema.Record(Schema.String, Schema.Array(call)),
})

// Include even the empty journals. The caller uses IDs; the observer uses slots.
function journals<T>(slots: typeof addresses.Type) {
  const byId = new Map<string, T[]>()
  const bySlot = Object.fromEntries(Object.entries(slots).map(([slot, id]) => {
    const rows: T[] = []
    byId.set(id, rows)
    return [slot, rows]
  }))
  return { byId, bySlot }
}

function missingSlot(expected: typeof addresses.Type, actual: typeof addresses.Type, logs: object) {
  return Object.keys(expected).some(slot => !Object.hasOwn(actual, slot) || !Object.hasOwn(logs, slot))
}

// Closed lab only: the plan accounts for all traffic at these recipients.
export function atRecipients(initialFlows: typeof addresses.Type, initialBooks: typeof addresses.Type) {
  const flows = { ...initialFlows }, books = { ...initialBooks }
  const ids = [...Object.values(flows), ...Object.values(books)]
  return (plan: typeof planSchema.Type, evidence: unknown): 'pass' | 'fail' | 'inconclusive' => {
    if (!Schema.is(planSchema)(plan) || !Schema.is(observations)(evidence) ||
        new Set(ids).size !== ids.length || ids.some(id => !id) ||
        missingSlot(flows, evidence.flows, evidence.prepared) ||
        missingSlot(books, evidence.books, evidence.received)) return 'inconclusive'

    const prepared = journals<typeof preparation.Type>(flows)
    const received = journals<typeof call.Type>(books)
    const pending = new Map<string, typeof preparation.Type>()
    for (const { flow, ...row } of plan.prepared) {
      const log = prepared.byId.get(flow)
      if (!log || pending.has(row.id) ||
          (row.notebook !== null && !received.byId.has(row.notebook))) return 'inconclusive'
      log.push(row)
      pending.set(row.id, row)
    }
    for (const id of plan.sent) {
      const row = pending.get(id)
      if (!row?.notebook) return 'inconclusive'
      received.byId.get(row.notebook)!.push({ id, text: row.text })
      pending.delete(id)
    }

    return isDeepStrictEqual(flows, { ...evidence.flows }) && isDeepStrictEqual(books, { ...evidence.books }) &&
      isDeepStrictEqual(prepared.bySlot, { ...evidence.prepared }) &&
      isDeepStrictEqual(received.bySlot, { ...evidence.received }) ? 'pass' : 'fail'
  }
}
