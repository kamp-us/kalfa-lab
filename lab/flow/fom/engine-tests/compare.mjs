import assert from 'node:assert/strict'
import { isDeepStrictEqual as same } from 'node:util'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'

// Preserve ID equality across snapshots, not the spelling of a fresh ID.
function normalize(rows) {
  const ids = new Map()
  return rows.map(row => ({...row, calls:row.calls.map(call => {
    if (typeof call.id !== 'string' || !call.id) return call
    if (!ids.has(call.id)) ids.set(call.id, ids.size)
    return {...call, id:String(ids.get(call.id))}
  })}))
}

async function record(check) {
  const jobs = []
  let steps = 0
  await check(async request => {
    const input = structuredClone(request)
    steps += input.steps.length
    assert.ok(jobs.length < 4 && steps <= 24, 'history budget')
    const job = {input}
    jobs.push(job)
    const rows = await run(structuredClone(input))
    assert.equal(rows.length, input.steps.length)
    job.rows = structuredClone(rows)
    return rows
  })
  assert.ok(jobs.length && steps)
  return {jobs, steps}
}

// Apply each fault to the entire recording before either suite can fail
// early. Neither a wrapper assertion nor a different job counts as a catch.
async function compare(check, jobs, {valid, wrap}) {
  let changed, different = false
  const recordings = []
  for (const {input, rows} of jobs) {
    const replay = wrap(async request => {
      assert.deepEqual(request, input)
      return structuredClone(rows)
    })
    const result = await replay(structuredClone(input))
    assert.equal(result.length, rows.length)
    different ||= JSON.stringify(rows) !== JSON.stringify(result)
    const before = normalize(rows), after = normalize(result)
    const i = before.findIndex((row, index) => !same(row, after[index]))
    if (i !== -1 && !changed) {
      const fields = Object.keys(before[i]).filter(key => !same(before[i][key], after[i][key]))
      changed = {job:recordings.length + 1, step:i + 1, fields}
    }
    recordings.push(result)
  }

  let index = 0, failure
  try {
    await check(async request => {
      if (!same(request, jobs[index]?.input)) throw Error('Different test input')
      return recordings[index++]
    })
  } catch (error) {
    if (error.code !== 'ERR_ASSERTION') throw error
    failure = error.message.split('\n')[0] || error.code
  }
  if (!failure && index !== jobs.length) throw Error('Different history budget')
  if (changed?.job > index) throw Error('Failed before seeing any fault')
  const outcome = valid ? changed || !different ? 'inconclusive' : failure ? 'false alarm' : 'accepted'
    : !changed ? 'inconclusive' : failure ? 'caught' : 'miss'
  return {outcome, changed, failure}
}

for (const [suite, check] of Object.entries({builder, blind})) {
  const {jobs, steps} = await record(check)
  console.log(suite, 'accepted original', jobs.length, 'jobs', steps, 'steps')
  for (const variant of variants) {
    const result = await compare(check, jobs, variant)
    console.log(JSON.stringify({suite, name:variant.name, ...result}))
    if (result.outcome !== (variant.valid ? 'accepted' : 'caught')) process.exitCode = 1
  }
}
