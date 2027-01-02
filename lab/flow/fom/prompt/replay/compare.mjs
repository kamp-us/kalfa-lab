import { compareSuites } from '../comparison.mjs'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'

// Assign names in deterministic traversal order across the entire history,
// not independently per frame. Preserve malformed ids and all other data.
function normalize(rows) {
  const names = new Map()
  function visit(value, key) {
    if (['change', 'request', 'notebook'].includes(key) && typeof value === 'string' && value) {
      if (!names.has(value)) names.set(value, String(names.size))
      return names.get(value)
    }
    if (Array.isArray(value)) return value.map(item => visit(item))
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map(k => [k, visit(value[k], k)]))
    }
    return value
  }
  return visit(rows)
}

await compareSuites({builder, blind, run, variants, normalize, budget:{jobs:4, steps:4}})
