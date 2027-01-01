// Preserve the exact observations compared by the original one-handler suites.
import { record as execute } from '../composition/subject.mjs'

export async function record(request) {
  const { snapshots, raw } = await execute(request)
  return {raw, snapshots:snapshots.map(({pending, reads, saved, sends, lookups, inputs, replies, reports, public:visible, exit}) =>
    ({pending, reads, saved, sends, lookups, inputs, replies, reports, public:visible, exit}))}
}
export const run = async request => (await record(request)).snapshots
