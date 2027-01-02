import assert from 'node:assert/strict'
import { isDeepStrictEqual as same } from 'node:util'

async function record(check, run, {count=2,maxCalls=4}) {
  const jobs = []
  await check(async input => {
    assert.ok(jobs.length < count)
    const job = structuredClone(input)
    const frames = await run(job)
    assert.equal(frames.length, job.steps.length)
    assert.ok(frames.filter(frame => frame.reply?.kind === 'success').length <= maxCalls)
    jobs.push({job, frames})
    return structuredClone(frames)
  })
  assert.equal(jobs.length, count)
  if (count === 2) assert.ok(jobs[0].job.alias !== jobs[1].job.alias || jobs[0].job.target !== jobs[1].job.target)
  return jobs
}

// Replay the histories at the original budget. An assertion before the
// altered recording was delivered isn't evidence against that alteration.
async function replay(check, jobs, recordings) {
  let seen = 0
  try {
    await check(async input => {
      if (!same(input, jobs[seen]?.job)) throw Error('Different replay input')
      return structuredClone(recordings[seen++])
    })
  } catch (error) {
    if (error.code !== 'ERR_ASSERTION') throw error
    return {seen, message:error.message.slice(0, 500)}
  }
  assert.equal(seen, jobs.length)
}

export async function compare(suite, check, run, variants, budget = {}) {
  const jobs = await record(check, run, budget)
  const originals = jobs.map(({frames}) => frames)
  assert.equal(await replay(check, jobs, originals), undefined)
  console.log(suite, 'accepted original; steps:', jobs.map(({job}) => job.steps.length))
  for (const {name, valid, change} of variants) {
    const changes = []
    const recordings = jobs.map(({job, frames}, index) => {
      const altered = change(structuredClone(frames), structuredClone(job))
      assert.equal(altered.length, frames.length)
      // Even a property-order-only alternative must make a visible edit.
      const step = frames.findIndex((row, i) => JSON.stringify(row) !== JSON.stringify(altered[i]))
      if (step !== -1) changes.push({job:index + 1, step:step + 1})
      return altered
    })
    const failure = await replay(check, jobs, recordings)
    let outcome = valid ? (failure ? 'false alarm' : 'accepted') : (failure ? 'caught' : 'miss')
    if (changes.length < (budget.minChanges ?? jobs.length)) outcome = 'inconclusive'
    if (outcome === 'caught') {
      outcome = 'inconclusive'
      for (let i = 0; i < failure.seen; i++) {
        const isolated = originals.slice()
        isolated[i] = recordings[i]
        const evidence = await replay(check, jobs, isolated)
        if (evidence && evidence.seen > i) {
          outcome = 'caught'
          failure.isolatedJob = i + 1
          break
        }
      }
    }
    console.log(JSON.stringify({suite, name, outcome, changes, failure}))
    if (outcome !== (valid ? 'accepted' : 'caught')) process.exitCode = 1
  }
}
