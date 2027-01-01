import { isDeepStrictEqual as equal } from 'node:util'
import { variants } from './variants.mjs'
import { check as blind } from './blind.mjs'
import { check as builder } from './builder.mjs'
import { run } from './subject.mjs'

// Let the suites see the actual references, including any unexpected aliasing.
// Record an independent copy only to check whether a mutation was exercised.
const original = { name: 'original', valid: true, wrap: fn => fn }
for (const [suite,check] of Object.entries({builder,blind})) {
  let baseline = false
  for (const variant of [original,...variants]) {
    let runs=0, steps=0, failure, rejection, difference
    async function observed(request) {
      try {
        runs++
        steps += request.steps.length
        if (runs > 6 || steps > 36) throw Error('Over budget')
        let raw
        const result = await variant.wrap(async input => {
          const frames = await run(input)
          raw = structuredClone(frames)
          return frames
        })(request)
        if (!difference && !equal(raw,result)) {
          const at = result.findIndex((frame,i) => !equal(frame,raw[i]))
          const field = Object.keys(raw[at]).find(key => !equal(result[at][key],raw[at][key]))
          difference = {run:runs,at,field}
        }
        if (!difference && JSON.stringify(raw)!==JSON.stringify(result)) difference = 'key order'
        return result
      } catch(error) { failure=error; throw error }
    }
    try { await check(observed) } catch(error) {
      if(error.code === 'ERR_ASSERTION') rejection = error.message.slice(0,450)
      else failure = error
    }
    if(variant === original) baseline = runs > 0 && !failure && !rejection
    const outcome = failure || !runs || !baseline || (variant.valid && variant !== original && !difference) ? 'inconclusive'
      : variant.valid ? rejection ? 'false alarm' : 'accepted'
      : !rejection ? 'miss' : difference ? 'caught' : 'inconclusive'
    console.log(JSON.stringify({suite,variant:variant.name,outcome,runs,steps,difference,rejection,failure:failure?.stack}))
    if (outcome !== (variant.valid ? 'accepted' : 'caught')) process.exitCode = 1
  }
}
