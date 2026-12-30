// Run inside the disposable packed consumer. Never edit pnpm's installed files.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { run } from 'node:test'
import cases from './cases.json' with { type: 'json' }

const text = file => readFileSync(file, 'utf8')
const suites = ['builder', 'blind']

// A broken import or an incomplete suite is not evidence of detecting a fault.
async function score(file) {
  const counts = { passed: 0, caught: 0, error: 0 }
  for await (const { type, data } of run({ files: [file], isolation: 'none', concurrency: 1 })) {
    if (type !== 'test:complete') continue
    const { details, name } = data
    const cause = details.error?.cause
    if (!details.passed) console.error(name, cause)
    if (data.skip || data.todo || data.nesting) counts.error++
    else if (details.passed) counts.passed++
    else if (cause?.code === 'ERR_ASSERTION') counts.caught++
    else counts.error++
  }
  console.log(JSON.stringify(counts))
}

function change(file, { before, after, prefix = '' }) {
  const input = text(file)
  assert.equal(input.split(before).length, 2, `expected one edit in ${file}`)
  writeFileSync(file, prefix + input.replace(before, () => after))
}

function attempt(cmd, args, timeout) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', timeout })
  if (result.error) throw result.error
  if (process.env.VERBOSE || result.status !== 0) process.stderr.write(result.stderr)
  return result
}

// The reader once shipped green consumers even when its types became `any`.
function declarations(copy, dir) {
  const file = `${copy}/dist/Diagnostics.d.ts`
  const original = text(file)
  for (const control of [
    null,
    { name: 'loose-types', before: '(declared: Diagnostic.Declared, fields: Fields)', after: '(declared: any, fields: any)' },
    { name: 'bypass-service', before: '(diagnostic: Checked)', after: '(diagnostic: Diagnostic.Reported)' },
  ]) {
    writeFileSync(file, original)
    if (control) change(file, control)
    const result = attempt('node_modules/.bin/tsc', [
      '--noEmit', '--strict', '--exactOptionalPropertyTypes', '--noUncheckedIndexedAccess',
      '--target', 'es2024', '--module', 'nodenext', '--types', 'node',
      ...suites.map(suite => `${dir}/${suite}.ts`),
    ], 30_000)
    const errors = result.stdout.trim().split('\n').filter(Boolean)
    if (!control) assert.equal(result.status, 0, result.stdout)
    else {
      assert.ok(result.status === 0 || result.status === 2, result.stdout)
      assert.ok(errors.every(line => /\.ts\(\d+,\d+\): error TS(2344|2578):/.test(line)), result.stdout)
      const scores = suites.map(s => errors.some(line => line.includes(`/${s}.ts(`)) ? 'caught' : 'pass')
      console.log(control.name, ...scores)
      if (!scores.includes('caught')) process.exitCode = 1
    }
  }
}

function compare() {
  const path = 'node_modules/@kalfa/diagnostics'
  const dir = 'challenge'
  mkdirSync(dir)
  const copy = `${dir}/${path}`
  for (const suite of suites) {
    const files = [`${suite}.test.mjs`, `${suite}.ts`]
    const lines = files.flatMap(file => text(file).split('\n')).filter(line => line.trim()).length
    assert.ok(lines <= 150, `${suite}: ${lines} nonblank lines exceed the 150-line budget`)
    for (const file of files) copyFileSync(file, `${dir}/${file}`)
  }
  copyFileSync('after-rejection.test.mjs', `${dir}/after-rejection.test.mjs`)
  const totals = { builder: 4, blind: 5, 'after-rejection': 2 }
  const runtime = Object.keys(totals)
  console.log('version', ...runtime)
  for (const subject of [{ name: 'original', valid: true }, ...cases]) {
    cpSync(path, copy, { recursive: true, dereference: true })
    if (subject.file) change(`${copy}/dist/${subject.file}`, subject)
    const scores = runtime.map(suite => {
      const file = `${dir}/${suite}.test.mjs`
      const result = attempt(process.execPath, [import.meta.filename, file], 20_000)
      assert.equal(result.status, 0, result.stderr)
      const { passed, caught, error } = JSON.parse(result.stdout)
      if (error || passed + caught !== totals[suite]) {
        console.error(result.stderr)
        return 'error'
      }
      return caught ? 'caught' : 'pass'
    })
    console.log(subject.name, ...scores)
    if (scores.includes('error') || scores.includes('caught') === subject.valid) process.exitCode = 1
  }
  cpSync(path, copy, { recursive: true, dereference: true })
  declarations(copy, dir)
}

if (process.argv[2]) await score(process.argv[2])
else compare()
