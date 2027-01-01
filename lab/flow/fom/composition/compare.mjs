import assert from 'node:assert/strict'
import { isDeepStrictEqual as same } from 'node:util'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'

// Run actual workers for each suite. Freeze their observations before a test
// sees them. A changed input, a crash or an inert fault cannot score a catch.
for (const [suite, check] of Object.entries({builder,blind})) {
  const cases = []
  let steps = 0
  await check(async request => {
    const input = structuredClone(request)
    steps += input.steps.length
    assert.ok(cases.length < 6 && steps <= 48, 'history budget')
    const rows = await run(request)
    cases.push({input,rows:structuredClone(rows)})
    return rows
  })
  assert.ok(cases.length && steps)
  console.log(suite, 'accepted original', cases.length, 'histories', steps, 'steps')
  for (const {name, valid, wrap} of variants) {
    let index = 0, changed, reordered = false, failure
    async function replay(request) {
      const original = cases[index++]
      if (!original || !same(original.input, request)) throw Error('Different test input')
      const rows = await wrap(async () => structuredClone(original.rows))(request)
      const at = rows.findIndex((row, i) => !same(row, original.rows[i]))
      if (at !== -1 && !changed) {
        const fields = Object.keys(rows[at]).filter(k => !same(rows[at][k], original.rows[at][k]))
        changed = {run:index, step:at+1, fields}
      }
      reordered ||= JSON.stringify(rows) !== JSON.stringify(original.rows)
      return rows
    }
    try { await check(replay) } catch (error) {
      if (error.code !== 'ERR_ASSERTION') throw error
      failure = error.message.split('\n')[0]
    }
    const outcome = valid ? failure ? 'false alarm' : !reordered || changed || index !== cases.length ? 'inconclusive' : 'accepted'
      : !changed ? 'inconclusive' : failure ? 'caught' : 'miss'
    console.log(JSON.stringify({suite,name,outcome,changed,failure}))
    if (outcome !== (valid ? 'accepted' : 'caught')) process.exitCode = 1
  }
}
