import { compareSuites } from '../prompt/comparison.mjs'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { run } from './subject.mjs'
import { variants } from './variants.mjs'

// Canonicalize only opaque identities, in fixed role order across BOTH rooms.
// Reusing or replacing an identity changes this pattern; key order does not.
function normalize(frames) {
  const ids = new Map()
  const copy = structuredClone(frames)
  for (const {children} of copy) {
    for (const role of ['pr', 'repair', 'verifier']) {
      const child = children[role]
      const id = child?.notebook
      if (typeof id !== 'string' || !id.length) continue
      if (!ids.has(id)) ids.set(id, `notebook-${ids.size}`)
      child.notebook = ids.get(id)
    }
  }
  return copy
}

await compareSuites({
  builder, blind, run, normalize, budget:{jobs:1, steps:16},
  variants:variants.map(({name, valid, change}) => ({
    name, valid,
    wrap: replay => async steps => change(await replay(steps), structuredClone(steps)),
  })),
})
