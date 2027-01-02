import { AssertionError } from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { read, hint } from '@kalfa/fabsh'
import { check as blind } from './blind.mjs'
import { check as builder } from './builder.mjs'
import { variants } from './variants.mjs'

async function run(suite, check, variant, eligible = true) {
  const row = { suite, variant: variant?.name ?? 'original', valid: variant?.valid ?? true,
    calls: 0, reads: 0, hints: 0, changed: 0 }
  let original, apiError, failure, checking = false
  function counted(method, fn) {
    return (...args) => {
      if (row.calls >= 24) throw new Error('API call limit exceeded')
      row.calls++
      row[method + 's']++
      const value = fn(...args)
      if (variant) original = structuredClone(value)
      return value
    }
  }
  const real = { read: counted('read', read), hint: counted('hint', hint) }
  try {
    const api = variant ? variant.wrap(real) : real
    function observe(method) {
      return (...args) => {
        try {
          const before = row.calls
          const result = api[method](...args)
          if (row.calls !== before + 1) throw new Error('Expected one genuine call')
          if (variant && !isDeepStrictEqual(original, result)) row.changed++
          return result
        } catch (error) {
          apiError = error ?? new Error('API threw without an error')
          throw error
        }
      }
    }
    checking = true
    await check({ read: observe('read'), hint: observe('hint') })
  } catch (error) {
    failure = error ?? new Error('Suite threw without an error')
  }
  if (failure !== undefined || apiError !== undefined) {
    const error = apiError ?? failure
    row.error = `${error.name}: ${error.message}`.slice(0, 400)
    if (!checking || apiError !== undefined || !(failure instanceof AssertionError)) row.status = 'crash'
    else if (!variant) row.status = 'original-failure'
    else if (variant.valid) row.status = 'false-alarm'
    else row.status = row.changed ? 'assertion-catch' : 'non-triggered'
  } else if (!variant) row.status = 'pass'
  else if (variant.valid) row.status = 'valid-alternative'
  else row.status = row.changed ? 'miss' : 'non-triggered'
  if (!eligible && row.status !== 'crash') row.status = 'unscored-original-failure'
  console.log(JSON.stringify(row))
  if (!['pass', 'assertion-catch', 'valid-alternative'].includes(row.status)) process.exitCode = 1
  return row.status
}

for (const [suite, check] of Object.entries({ blind, builder })) {
  const eligible = await run(suite, check) === 'pass'
  for (const variant of variants) await run(suite, check, variant, eligible)
}
