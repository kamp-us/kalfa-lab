import { isDeepStrictEqual as equal } from 'node:util'

// A completed verification in this experiment has exactly one call in its notebook.
const observed = (field, wanted) => ({ expected, actual }) => {
  if (!Object.hasOwn(actual, field)) return 'inconclusive'
  return equal(actual[field], wanted(expected)) ? 'pass' : 'fail'
}
export const originalRecipient = delivery(
  observed('notebook', expected => expected.notebook),
  observed('accepted', expected => [{ id: expected.id, input: expected.proposal }]),
)
export const originalProposal = observed('checks', expected => [expected.proposal])

export function delivery(...checks) {
  return observation => {
    const { actual, expected } = observation
    if (!expected || !actual || !checks.length) return 'inconclusive'
    const results = checks.map(check => check(observation))
    if (results.includes('fail')) return 'fail'
    return results.every(result => result === 'pass') ? 'pass' : 'inconclusive'
  }
}

export const delivered = delivery(originalRecipient, originalProposal)
