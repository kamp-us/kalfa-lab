import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { run } from 'node:test'
import { calls, crashes, versions } from './study.ts'

const suite = process.argv[2]
if (suite) {
  const results = { pass: 0, caught: 0, error: 0, calls }
  for await (const { type, data } of run({ files: [suite], isolation: 'none', concurrency: 1 })) {
    if (type !== 'test:complete') continue
    const { details, name } = data
    const cause = details.error?.cause
    if (crashes.length || data.skip || data.todo || data.nesting) {
      console.error('invalid test or crash', name, crashes.splice(0))
      results.error++
    } else if (details.passed) results.pass++
    else {
      console.error(process.env.WATCH_VARIANT, suite, name, cause)
      if (cause?.code === 'ERR_ASSERTION') results.caught++
      else results.error++
    }
  }
  console.log(JSON.stringify(results))
} else {
  const suites = ['builder', 'blind', 'example', 'follow']
  const expected = { builder: 8, blind: 8, example: 2, follow: 4 }
  console.log('version', ...suites, '(inspect/run calls)')
  for (const name of Object.keys(versions)) {
    const valid = name === 'original' || name === 'copy'
    const scores = suites.map(label => {
      const child = spawnSync(process.execPath, ['compare.mjs', `${label}.test.mjs`], {
        env: { ...process.env, WATCH_VARIANT: name }, encoding: 'utf8', timeout: 15000,
      })
      assert.equal(child.status, 0, child.error?.message ?? child.stderr)
      const { pass, caught, error, calls } = JSON.parse(child.stdout)
      if (process.env.VERBOSE || error || (valid && caught)) process.stderr.write(child.stderr)
      assert.equal(pass + caught + error, expected[label], `incomplete ${label} suite`)
      assert.ok(calls.inspect > 0 && calls.inspect <= 36 && calls.run <= 36)
      const result = error ? 'error' : caught ? 'caught' : 'pass'
      return `${result}:${calls.inspect}/${calls.run}`
    })
    console.log(name, ...scores)
    if (scores.some(s => s.startsWith('error')) || valid === scores.some(s => s.startsWith('caught'))) process.exitCode = 1
  }
}
