import assert from 'node:assert/strict'
import { isDeepStrictEqual as same } from 'node:util'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'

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

async function record(check) {
  const jobs = []
  let steps = 0
  await check(async request => {
    const input = structuredClone(request)
    steps += input.length
    assert.ok(jobs.length < 3 && steps <= 36, 'history budget')
    const job = {input}
    jobs.push(job)
    const rows = await run(structuredClone(input))
    assert.equal(rows.length, input.length)
    job.rows = structuredClone(rows)
    return rows
  })
  assert.ok(jobs.length && steps)
  return {jobs, steps}
}

async function replay(check, jobs, recordings) {
  let index = 0
  try {
    await check(async request => {
      if (!same(request, jobs[index]?.input)) throw Error('Different test input')
      return structuredClone(recordings[index++])
    })
  } catch (error) {
    if (error.code !== 'ERR_ASSERTION') throw error
    return {seen:index, message:error.message.slice(0, 500)}
  }
  if (index !== jobs.length) throw Error('Different history budget')
}

async function compare(check, jobs, {valid, wrap}) {
  const recordings = [], changes = []
  let different = false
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
    different ||= JSON.stringify(rows) !== JSON.stringify(result)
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
    const outcome = failure ? 'false alarm' : valid && !changes.length && different ? 'accepted' : 'inconclusive'
    return {outcome, changes, failure}
  }
  if (!failure) return {outcome:'miss', changes}
  // Report the first altered observation, not a guessed assertion location.
  // Require the failure to reproduce with only that job altered.
  for (const changed of changes) {
    if (changed.job > failure.seen) break
    const isolated = jobs.map(({rows}, i) => i + 1 === changed.job ? recordings[i] : rows)
    const evidence = await replay(check, jobs, isolated)
    if (evidence && evidence.seen >= changed.job) return {outcome:'caught', changed, failure:evidence}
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
