import { compareSuites } from '../prompt/comparison.mjs'
import { check as builder } from './builder.mjs'
import { check as independent } from './blind.mjs'
import { run } from './subject.mjs'
import { variants } from './variants.mjs'

// The independent suite collects failures. Only a failed assertion counts
// as detecting a variant; an error in the adapter still fails the command.
async function blind(run) {
  try { await independent(run) }
  catch (error) {
    if (error instanceof AggregateError && error.errors.length &&
        error.errors.every(failure => failure.cause?.code === 'ERR_ASSERTION')) throw error.errors[0].cause
    throw error
  }
}

function normalize(rows) {
  return structuredClone(rows).map(row => {
    const ids = new Map()
    for (const frame of row.frames) {
      for (const attempt of [...frame.outer,...frame.inner]) {
        if (attempt.method === 'send' && !ids.has(attempt.id)) ids.set(attempt.id,ids.size)
        attempt.id = ids.get(attempt.id) ?? attempt.id
      }
    }
    return row
  })
}
await compareSuites({builder,blind,run,variants,normalize,budget:{jobs:8,steps:8}})
