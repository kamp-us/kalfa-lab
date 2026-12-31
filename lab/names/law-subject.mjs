import { atRecipients as actual } from './Save.laws.ts'
import { wrap } from './law-variants.mjs'

let calls = 0
export function atRecipients(flows, books) {
  const check = wrap(process.env.DIAGNOSTIC_VARIANT ?? 'original', actual(flows, books))
  return (plan, evidence) => {
    if (++calls > 32) throw new Error('More than 32 law verdicts')
    return check(plan, evidence)
  }
}
