import assert from 'node:assert/strict'
import { isDeepStrictEqual as same } from 'node:util'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'

// One dictionary per history, not per row or per observer. Even an internally
// consistent rewrite of yesterday's push at reopen must remain visible.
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

async function record(check) {
  const jobs = []
  let steps = 0
  await check(async request => {
    const input = structuredClone(request)
    steps += input.length
    assert.ok(jobs.length < 2 && steps <= 18, 'history budget')
    const pushes = input.filter(step => step.op === 'push')
    assert.ok(pushes.length <= 3)
    assert.equal(new Set(pushes.map(step => step.key)).size, pushes.length)
    const job = {input}
    jobs.push(job)
    const rows = await run(structuredClone(input))
    assert.equal(rows.length, input.length)
    // The receiver can return current === reports[n]. Detach these views
    // separately: otherwise the opaque-label control relabels one SHA twice
    // (first run: builder job 1 step 4, blind job 1 step 6 became undefined).
    job.rows = rows.map(({current, ...rest}) => ({...structuredClone(rest), current:structuredClone(current)}))
    return rows
  })
  assert.ok(jobs.length && steps)
  return {jobs, steps}
}

async function replay(check, jobs, recordings) {
  let seen = 0
  try {
    await check(async request => {
      if (!same(request, jobs[seen]?.input)) throw Error('Different replay input')
      return structuredClone(recordings[seen++])
    })
  } catch (error) {
    if (error.code !== 'ERR_ASSERTION') throw error
    return {seen, message:error.message.split('\n')[0]}
  }
  if (seen !== jobs.length) throw Error('Different history budget')
}

async function compare(check, jobs, {valid, wrap}) {
  const recordings = [], changes = []
  let edited = false
  for (const {input, rows} of jobs) {
    let calls = 0
    const altered = wrap(async request => {
      assert.deepEqual(request, input)
      calls++
      return structuredClone(rows)
    })
    const result = await altered(structuredClone(input))
    assert.equal(calls, 1)
    assert.equal(result.length, rows.length)
    // Only use serialization to tell an exercised key-order control from a no-op.
    edited ||= JSON.stringify(rows) !== JSON.stringify(result)
    const before = normalize(rows), after = normalize(result)
    const i = before.findIndex((row, index) => !same(row, after[index]))
    if (i !== -1) {
      const fields = Object.keys(before[i]).filter(key => !same(before[i][key], after[i][key]))
      changes.push({job:recordings.length + 1, step:i + 1, fields})
    }
    recordings.push(structuredClone(result))
  }
  const failure = await replay(check, jobs, recordings)
  if (valid || !changes.length) {
    const outcome = changes.length ? 'invalid control' : failure ? 'false alarm' :
      valid && edited ? 'accepted' : 'unchanged'
    return {outcome, changes, failure}
  }
  if (!failure) return {outcome:'miss', changes}
  // First changed step is not necessarily the rejecting assertion. Reproduce
  // the rejection with only one changed job before crediting the suite.
  for (const {job} of changes) {
    if (job > failure.seen) break
    const isolated = jobs.map(({rows}, i) => i + 1 === job ? recordings[i] : rows)
    const evidence = await replay(check, jobs, isolated)
    if (evidence && evidence.seen >= job) return {outcome:'caught', changes, isolatedJob:job, failure:evidence}
  }
  return {outcome:'inconclusive', changes, failure}
}

for (const [suite, check] of Object.entries({builder, blind})) {
  const {jobs, steps} = await record(check)
  assert.equal(await replay(check, jobs, jobs.map(job => job.rows)), undefined)
  console.log(suite, 'accepted original', jobs.length, 'jobs', steps, 'steps')
  for (const variant of variants) {
    const result = await compare(check, jobs, variant)
    console.log(JSON.stringify({suite, name:variant.name, ...result}))
    if (result.outcome !== (variant.valid ? 'accepted' : 'caught')) process.exitCode = 1
  }
}
