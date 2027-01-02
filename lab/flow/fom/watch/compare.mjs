import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'
import { compareSuites } from '../prompt/comparison.mjs'

// One naming scope per job. Reuse change labels across all four histories
// and all snapshots, including those taken after a restart.
function normalize(rows) {
  const notebooks = new Map(), changes = new Map()
  function label(names, record, key) {
    const value = record?.[key]
    if (typeof value !== 'string' || !value) return
    if (!names.has(value)) names.set(value, String(names.size))
    record[key] = names.get(value)
  }
  const copy = structuredClone(rows)
  for (const row of copy) {
    label(notebooks, row, 'notebook')
    for (const key of ['inputs', 'events', 'reviews', 'reports']) {
      if (Array.isArray(row[key])) for (const item of row[key]) label(changes, item, 'change')
    }
  }
  return copy
}

await compareSuites({builder, blind, run, variants, normalize, budget:{jobs:2, steps:20}})
