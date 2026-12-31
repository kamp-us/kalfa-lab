import { isDeepStrictEqual } from 'node:util'
import { Schema } from 'effect'
import type { Preparation } from './Flow.ts'

// The caller keeps the intended flow, notebook and input. The observer reads
// both kinds of journal, including all the places that must not get this ID.
const key = Schema.NonEmptyString
const call = Schema.Struct({ id: key, text: key })
const preparation = Schema.Struct({ ...call.fields, actor: key, name: key, notebook: Schema.NullOr(key) })
const observations = Schema.Struct({
  books: Schema.Record(key, key),
  flows: Schema.Record(key, key),
  prepared: Schema.Record(key, Schema.Array(preparation)),
  received: Schema.Record(key, Schema.Array(call)),
})
type Addresses = Readonly<Record<string, string>>
type Expected = Preparation & { flow: string, stage: 'held' | 'sent' }

function find<T extends { id: string }>(ids: Addresses, logs: Readonly<Record<string, readonly T[]>>, id: string) {
  return Object.entries(ids).flatMap(([slot, uuid]) =>
    logs[slot]!.filter(call => call.id === id).map(call => ({ uuid, call })))
}

export function atRecipients(initialFlows: Addresses, initialBooks: Addresses) {
  const flows = { ...initialFlows }, books = { ...initialBooks }
  const slots = [...Object.values(flows), ...Object.values(books)]
  return ({ flow, stage, ...request }: Expected, evidence: unknown) => {
    if (!Schema.is(observations)(evidence) || !flow || !request.notebook ||
        !Object.values(flows).includes(flow) || !Object.values(books).includes(request.notebook) ||
        new Set(slots).size !== slots.length ||
        !isDeepStrictEqual(Object.keys(flows).sort(), Object.keys(evidence.prepared).sort()) ||
        !isDeepStrictEqual(Object.keys(books).sort(), Object.keys(evidence.received).sort())) return 'inconclusive'
    if (!isDeepStrictEqual(flows, evidence.flows) || !isDeepStrictEqual(books, evidence.books)) return 'fail'
    const { id, text, notebook } = request
    const prepared = find(flows, evidence.prepared, id)
    const received = find(books, evidence.received, id)
    const expected = stage === 'held' ? [] : [{ uuid: notebook, call: { id, text } }]
    return isDeepStrictEqual(prepared, [{ uuid: flow, call: request }]) &&
      isDeepStrictEqual(received, expected) ? 'pass' : 'fail'
  }
}
