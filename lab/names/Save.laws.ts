import { isDeepStrictEqual } from 'node:util'
import { Schema } from 'effect'
import { Flow } from './Flow.ts'

const key = Schema.NonEmptyString
const addresses = Schema.Record(Schema.String, key)
// Preparing a Save does not imply that Notes will accept the text.
const fields = Flow.operations.prepare.input.fields
const call = Schema.Struct({ id: key, text: fields.text })
const preparation = Schema.Struct({ ...fields, id: key, notebook: Schema.NullOr(key) })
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

// Closed lab only: the plan accounts for all traffic at these recipients.
export function atRecipients(initialFlows: typeof addresses.Type, initialBooks: typeof addresses.Type) {
  const flows = { ...initialFlows }, books = { ...initialBooks }
  const ids = [...Object.values(flows), ...Object.values(books)]
  return (plan: typeof planSchema.Type, evidence: unknown): 'pass' | 'fail' | 'inconclusive' => {
    if (!Schema.is(planSchema)(plan) || !Schema.is(observations)(evidence) ||
        new Set(ids).size !== ids.length || ids.some(id => !id) ||
        Object.keys(flows).some(slot => !Object.hasOwn(evidence.flows, slot) || !Object.hasOwn(evidence.prepared, slot)) ||
        Object.keys(books).some(slot => !Object.hasOwn(evidence.books, slot) || !Object.hasOwn(evidence.received, slot))) return 'inconclusive'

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
