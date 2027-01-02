import { AssertionError } from 'node:assert'
import { Effect } from 'effect'
import { dispatcher, PendingDelivery } from '../demo/session.mjs'
import { check as builder } from './controls.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'

for (const [suite,check] of Object.entries({builder,blind})) {
  for (const {name,valid,wrap} of [{name:'baseline',valid:true,wrap:x=>x},...variants]) {
    let passes = 0, failure
    const api = wrap({Effect,PendingDelivery,dispatcher(...args) {
      const dispatch = dispatcher(...args)
      return (...inputs) => {
        if (++passes > 10) throw Error('Too many passes')
        return dispatch(...inputs)
      }
    }})
    try { await check(api) } catch (error) { failure = error }
    const outcome = !passes ? 'not exercised' : !failure ? (valid ? 'accepted' : 'miss')
      : !valid && failure instanceof AssertionError ? 'caught' : 'error'
    console.log(JSON.stringify({suite,name,passes,outcome,reason:failure?.message}))
    if (outcome === 'error') console.error(failure)
    if (!['accepted','caught'].includes(outcome)) process.exitCode = 1
    if (name === 'baseline' && outcome !== 'accepted') break
  }
}
