import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'
import { compareSuites } from '../comparison.mjs'

// Label by first appearance across the whole job, not per source or read.
// Keep occurrence order, repeated IDs and the link to the original scan.
function normalize(rows) {
  const occurrences = new Map(), changes = new Map()
  function label(names, id) {
    if (typeof id !== 'string' || !id) return id
    if (!names.has(id)) names.set(id, String(names.size))
    return names.get(id)
  }
  const report = data => data?.change === undefined ? data : {...data, change:label(changes, data.change)}
  return rows.map(reply => {
    if (reply?.kind === 'scan') return {reply:{...reply, reports:reply.reports.map(report)}}
    if (reply?.kind === 'history') return {reply:{...reply, events:reply.events.map(event => ({
      ...event, id:label(occurrences, event.id), data:report(event.data),
    }))}}
    return {reply}
  })
}

await compareSuites({builder, blind, run, variants, normalize, budget:{jobs:1, steps:24}})
