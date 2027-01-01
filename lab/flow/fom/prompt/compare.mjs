import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'
import { compareSuites } from './comparison.mjs'

// Preserve change equality across both journals and every snapshot in a job.
function normalize(rows) {
  const names = new Map()
  function event({change, ...rest}) {
    if (typeof change === 'string' && change) {
      if (!names.has(change)) names.set(change, String(names.size))
      change = names.get(change)
    }
    return {...rest, change}
  }
  return rows.map(({reply, reviews, reports}) => ({
    reply:reply?.kind === 'error' ? {kind:'error'} : reply,
    reviews:reviews.map(event), reports:reports.map(event),
  }))
}

await compareSuites({builder,blind,run,variants,normalize,budget:{jobs:3,steps:36}})
