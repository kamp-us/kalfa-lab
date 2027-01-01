import { variants } from './variants.mjs'
import { check as blind } from './blind.mjs'
import { check as builder } from './builder.mjs'
import { run } from './subject.mjs'

const original = { name: 'original', valid: true, wrap: f => f }
for (const [name, check] of Object.entries({ builder, blind })) {
  for (const variant of [original, ...variants]) {
    let runs = 0, steps = 0, failure, rejected, changed = false
    const subject = async request => {
      let raw
      try {
        runs++
        steps += request.steps.length
        if (runs > 6 || steps > 24) throw Error('Over budget')
        const result = await variant.wrap(async input => {
          if (request.forward !== input.forward) changed = true
          raw = await run(input)
          return raw
        })(request)
        if (JSON.stringify(raw) !== JSON.stringify(result)) changed = true
        return result
      } catch (error) { failure = error; throw error }
    }
    try { await check(subject) } catch (error) {
      if (error.code === 'ERR_ASSERTION') rejected = error.message.split('\n')[0]
      else failure = error
    }
    const outcome = failure || !runs || (variant !== original && !changed) ? 'inconclusive'
      : variant.valid ? rejected ? 'false alarm' : 'accepted'
      : rejected ? 'caught' : 'miss'
    console.log(name, variant.name, outcome, { runs, steps }, failure ?? rejected ?? '')
    if (outcome !== (variant.valid ? 'accepted' : 'caught')) process.exitCode = 1
  }
}
