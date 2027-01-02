import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'
import { compareSuites } from '../comparison.mjs'

// Normalize each cumulative snapshot independently: later edits to an old
// call must remain visible. Never move sends or sort the displayed answers.
function normalize(rows) {
  const ends = []
  return rows.map(row => {
    const calls = row.calls.slice()
    ends.push(calls.length)
    let start = 0
    for (const end of ends) {
      const slots = []
      for (let i = start; i < end; i++) if (calls[i]?.method === 'lookup') slots.push(i)
      const sorted = slots.map(i => calls[i]).sort((a,b) =>
        a.request < b.request ? -1 : a.request > b.request ? 1 : 0)
      slots.forEach((slot,i) => { calls[slot] = sorted[i] })
      start = end
    }
    return {...row, calls}
  })
}

await compareSuites({builder, blind, run, variants, normalize, budget:{jobs:1, steps:18}})
