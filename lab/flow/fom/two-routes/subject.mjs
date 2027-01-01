// Translate the historical one-notebook fixture, not the script. In these
// recordings both interruption names referred to the Audit destination.
import { record as execute } from '../composition/subject.mjs'

export async function record(request) {
  const {source, start, steps} = request
  const books = { get mine() { return request.notes }, can:[] }
  const {raw, snapshots} = await execute({source, start, books, steps:steps.map(step => {
    if (step.op === 'archive' || step.op === 'add') return {book:'mine', ...step}
    if (step.cut) return {...step, cut:`audit-${step.cut}`}
    return step
  })})
  return {raw, snapshots:snapshots.map(({pending,auditSends,auditLookups,audit,reads,reviewSends,inputs,replies,public:visible,exit}) =>
    ({pending,auditSends,auditLookups,audit,reads:reads.map(({change,notes}) => ({change,notes})),
      reviewSends,inputs,replies,public:visible,exit}))}
}
export const run = async request => (await record(request)).snapshots
