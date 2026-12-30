// Run only in the disposable, installed consumer prepared by packages/fabsh/run.
import { spawnSync } from 'node:child_process'
import { copyFileSync, globSync, writeFileSync } from 'node:fs'
import { cases } from './subject.mjs'
import { retained } from './retained.mjs'
import * as reader from '../reader.ts'

console.log('Retained handles: read, event hint, refusal, separate handle', retained(reader))

const suites = globSync('*.test.mjs').sort()
if (!suites.length) throw Error('No suites')
for (const file of [...suites, 'reader.ts']) copyFileSync(file, `challenge/${file}`)
writeFileSync('challenge/package.json', JSON.stringify({
  type: 'module', name: '@kalfa/fabsh', exports: './subject.mjs',
}))

function score(name, suite) {
  const child = spawnSync(process.execPath, ['score.mjs', name, suite], {
    cwd: 'challenge', encoding: 'utf8', timeout: 15000,
    env: { ...process.env, READER_CASE: name },
  })
  if (child.status !== 0) throw child.error ?? Error(child.stderr || `Lost ${suite}`)
  const { passed, assertions, errors, calls } = JSON.parse(child.stdout)
  const limit = {
    'builder.test.mjs': 1000, 'verifier.test.mjs': 1000, 'blind-follow.test.mjs': 60,
  }[suite] ?? 150
  if (!calls || calls > limit || !(passed + assertions + errors)) {
    throw Error(`${name}/${suite}: invalid run: ${child.stdout}`)
  }
  if (process.env.VERBOSE) {
    console.error(name, suite, child.stdout.trim())
    process.stderr.write(child.stderr)
  }
  if (assertions) return errors ? 'both' : 'caught'
  return errors ? 'error' : 'pass'
}

console.log('reader', ...suites)
for (const name of ['installed', ...Object.keys(cases)]) {
  const scores = suites.map(suite => score(name, suite))
  console.log(name, ...scores)
  const valid = ['installed', 'copy', 'consumer-copy'].includes(name)
  if (valid ? !scores.every(s => s === 'pass') : !scores.includes('caught')) {
    process.exitCode = 1
  }
}
