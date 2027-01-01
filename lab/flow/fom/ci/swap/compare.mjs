import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { observe } from './subject.mjs'
import { compareSuites } from '../../prompt/comparison.mjs'

// Opaque Git IDs can change, their relationships cannot. Anchor substitutions
// only in actual pushes, not arbitrary 40-character strings in the recording.
function normalize(rows) {
  return rows.map(row => {
    const names = new Map(row.states[1]?.pushes.map(({sha,key}) => [sha,key]))
    return JSON.parse(JSON.stringify(row, (key,value) =>
      ['sha','commit','tested'].includes(key) ? names.get(value) ?? value : value))
  })
}

await compareSuites({builder,blind,run:observe,variants,normalize,budget:{jobs:8,steps:8}})
