import { isDeepStrictEqual } from 'node:util'

// Compare unordered deliveries, preserving duplicates and the complete call.
// An absent recording is inconclusive. A recorded empty list is evidence.
export const matches = (field, expected) => record => {
  if (!Object.hasOwn(record, field)) return 'unknown'
  if (!Array.isArray(record[field])) return 'fail'
  const left = [...record[field]]
  for (const item of expected) {
    const index = left.findIndex(actual => isDeepStrictEqual(actual, item))
    if (index < 0) return 'fail'
    left.splice(index, 1)
  }
  return left.length === 0 ? 'pass' : 'fail'
}

export const together = (first, ...rest) => record => {
  const verdicts = [first, ...rest].map(check => check(record))
  if (verdicts.includes('fail')) return 'fail'
  return verdicts.includes('unknown') ? 'unknown' : 'pass'
}
