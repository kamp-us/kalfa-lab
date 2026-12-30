import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { variants } from './compile.ts'

// Keep the budget and the number of active tests visible. A crash isn't a catch.
const suites = { builder: [8, 100], blind: [8, 100], 'route-follow': [3, 35], retained: [1, 2] }
console.log('variant', ...Object.keys(suites))
for (const variant of Object.keys(variants)) {
  const valid = variant === 'original' || variant === 'copy'
  const results = []
  for (const [suite, [count, budget]] of Object.entries(suites)) {
    const child = spawnSync(process.execPath, ['score.mjs', `${suite}.test.mjs`], {
      env: { ...process.env, VARIANT: variant }, encoding: 'utf8', timeout: 15000,
    })
    assert.equal(child.status, 0, child.error?.message ?? child.stderr)
    const { passed, assertions, errors, calls } = JSON.parse(child.stdout)
    if (process.env.VERBOSE || errors || (valid && assertions)) process.stderr.write(child.stderr)
    assert.equal(passed + assertions + errors, count, suite)
    assert.ok(calls > 0 && calls <= budget, `${suite}: ${calls} calls`)
    results.push(errors ? 'error' : assertions ? 'caught' : 'pass')
  }
  console.log(variant, ...results)
  if (results.includes('error') || valid === results.includes('caught')) process.exitCode = 1
}
