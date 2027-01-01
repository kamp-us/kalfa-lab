import assert from 'node:assert/strict'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'
import { compareSuites } from '../prompt/comparison.mjs'

// One dictionary per history, not per row or per observer.
function normalize(rows) {
  const labels = new Map()
  function id(value) {
    if (typeof value !== 'string' || !value) return value
    if (!labels.has(value)) labels.set(value, String(labels.size))
    return labels.get(value)
  }
  const report = item => ({...item, commit:id(item.commit)})
  return rows.map(row => ({
    ...row,
    pushes:row.pushes.map(p => ({...p, sha:id(p.sha)})),
    runs:row.runs.map(r => ({...r, commit:id(r.commit), tested:id(r.tested)})),
    reports:row.reports.map(report),
    current:row.current && report(row.current),
  }))
}

async function record(steps) {
  const pushes = steps.filter(step => step.op === 'push')
  assert.ok(pushes.length <= 3)
  assert.equal(new Set(pushes.map(step => step.key)).size,pushes.length)
  // current can be a reference to reports[n]. Detach it before mutating:
  // the first opaque-ID control otherwise renamed the same SHA twice.
  return (await run(steps)).map(row => ({...row,current:structuredClone(row.current)}))
}

await compareSuites({builder,blind,run:record,variants,normalize,budget:{jobs:2,steps:18}})
