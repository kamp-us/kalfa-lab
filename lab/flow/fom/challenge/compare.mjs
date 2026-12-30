import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { run } from 'node:test'
import { calls, crashes } from './fom.ts'

const suite = process.argv[2]
if (suite !== '--compare') {
  const result = { tests: [], caught: 0, errors: 0, calls }
  for await (const { type, data } of run({ files: [suite], isolation: 'none', concurrency: 1 })) {
    if (type !== 'test:complete') continue
    const { name, details } = data
    result.tests.push(name)
    if (crashes.length || data.skip || data.todo || data.nesting) {
      result.errors++
      console.error('invalid trial', name, crashes.splice(0))
    } else if (!details.passed) {
      const reason = details.error?.cause
      console.error(process.env.FOM_CASE, suite, name, reason)
      if (reason?.code === 'ERR_ASSERTION') result.caught++
      else result.errors++
    }
  }
  console.log(JSON.stringify(result))
} else {
  const cases = JSON.parse(readFileSync('cases.json', 'utf8'))
  const labels = process.argv.slice(3)
  const expected = new Map()
  console.log('case', ...labels, '(compile/run)')
  for (const name of ['original', 'copy', ...Object.keys(cases).filter(n => !['original', 'copy'].includes(n))]) {
    assert.ok(Object.hasOwn(cases, name))
    const valid = name === 'original' || name === 'copy'
    const scores = labels.map(label => {
      const child = spawnSync(process.execPath, ['compare.mjs', `${label}.test.mjs`], {
        env: { ...process.env, FOM_CASE: name }, encoding: 'utf8', timeout: 20000,
      })
      assert.equal(child.status, 0, child.error?.message ?? child.stderr)
      const { tests, caught, errors, calls } = JSON.parse(child.stdout)
      if (process.env.VERBOSE || errors || (valid && caught)) process.stderr.write(child.stderr)
      if (name === 'original') expected.set(label, tests)
      assert.ok(tests.length && calls.compile && calls.compile <= 60 && calls.run <= 60)
      assert.deepEqual(tests, expected.get(label), `incomplete ${label} suite`)
      const status = errors ? 'error' : caught ? 'caught' : 'pass'
      return `${status}:${calls.compile}/${calls.run}`
    })
    console.log(name, ...scores)
    if (!scores.length || scores.some(s => s.startsWith('error')) || valid === scores.some(s => s.startsWith('caught')))
      process.exitCode = 1
  }
}
