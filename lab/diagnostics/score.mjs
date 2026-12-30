import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { run } from 'node:test'

// Each process loads one consumer and one version of the installed package.
// A broken import or an incomplete suite is not evidence of detecting a fault.
async function score(file) {
  const counts = { passed: 0, caught: 0, error: 0 }
  for await (const { type, data } of run({ files: [file], isolation: 'none', concurrency: 1 })) {
    if (type !== 'test:complete') continue
    const { details, name } = data
    const failure = details.error?.cause
    // An assertion wrapped around the whole program may hide a crash.
    const cause = failure?.operator === 'doesNotThrow' ? failure.actual : failure
    if (!details.passed) console.error(name, cause)
    if (data.skip || data.todo || data.nesting) counts.error++
    else if (details.passed) counts.passed++
    else if (cause?.code === 'ERR_ASSERTION') counts.caught++
    else counts.error++
  }
  console.log(JSON.stringify(counts))
}

export function compareVersion(dir, totals, name, valid) {
  const scores = Object.entries(totals).map(([suite, total]) => {
    const result = spawnSync(process.execPath, [import.meta.filename, `${dir}/${suite}.test.mjs`], {
      env: { ...process.env, DIAGNOSTIC_VARIANT: name }, encoding: 'utf8', timeout: 20_000,
    })
    if (result.error) throw result.error
    assert.equal(result.status, 0, result.stderr)
    const { passed, caught, error } = JSON.parse(result.stdout)
    const invalid = error || passed + caught !== total
    if (process.env.VERBOSE || invalid || (valid && caught)) process.stderr.write(result.stderr)
    if (invalid) return 'error'
    return caught ? 'caught' : 'pass'
  })
  console.log(name, ...scores)
  if (scores.includes('error') || scores.includes('caught') === valid) process.exitCode = 1
}

if (import.meta.main) await score(process.argv[2])
