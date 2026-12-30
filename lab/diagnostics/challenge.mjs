// Run inside the disposable packed consumer. Never edit pnpm's installed files.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { compareVersion } from './score.mjs'
import cases from './cases.json' with { type: 'json' }

const text = file => readFileSync(file, 'utf8')
const suites = ['builder', 'blind']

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
  const tests = [...suites, 'builder-locations', 'blind-locations']
  for (const suite of tests) copyFileSync(`${suite}.ts`, `${dir}/${suite}.ts`)
  console.log('types', ...tests)
  const service = `${copy}/dist/Diagnostics.d.ts`
  const diagnostic = `${copy}/dist/Diagnostic.d.ts`
  for (const control of [
    null,
    { name: 'loose-types', file: service, before: '(declared: Diagnostic.Declared<R>, fields: NoInfer<Fields<R>>)', after: '(declared: any, fields: any)' },
    { name: 'bypass-service', file: service, before: '(diagnostic: Checked)', after: '(diagnostic: Diagnostic.Reported)' },
    { name: 'forget-report-roles', file: service, before: 'fields: NoInfer<Fields<R>>', after: 'fields: Fields' },
    { name: 'forget-carry-roles', file: diagnostic, before: 'fields: CarriedText<NoInfer<R>>', after: 'fields: CarriedText<Roles | undefined>' },
  ]) {
    const original = control && text(control.file)
    if (control) change(control.file, control)
    const result = attempt('node_modules/.bin/tsc', [
      '--noEmit', '--strict', '--exactOptionalPropertyTypes', '--noUncheckedIndexedAccess',
      '--target', 'es2024', '--module', 'nodenext', '--types', 'node',
      ...tests.map(suite => `${dir}/${suite}.ts`),
    ], 30_000)
    if (control) writeFileSync(control.file, original)
    const errors = result.stdout.trim().split('\n').filter(Boolean)
    if (!control) assert.equal(result.status, 0, result.stdout)
    else {
      assert.ok(result.status === 0 || result.status === 2, result.stdout)
      assert.ok(errors.every(line => /\.ts\(\d+,\d+\): error TS(2344|2578):/.test(line)), result.stdout)
      const scores = tests.map(s => errors.some(line => line.includes(`/${s}.ts(`)) ? 'caught' : 'pass')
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
    copyFileSync(files[0], `${dir}/${files[0]}`)
  }
  for (const file of ['after-rejection.test.mjs', 'command.ts', 'report-boundary.test.mjs']) {
    copyFileSync(file, `${dir}/${file}`)
  }
  const totals = { builder: 4, blind: 5, 'after-rejection': 2, 'report-boundary': 4 }
  const runtime = Object.keys(totals)
  console.log('version', ...runtime)
  for (const subject of [{ name: 'original', valid: true }, ...cases]) {
    cpSync(path, copy, { recursive: true, dereference: true })
    if (subject.file) change(`${copy}/dist/${subject.file}`, subject)
    compareVersion(dir, totals, subject.name, subject.valid)
  }
  cpSync(path, copy, { recursive: true, dereference: true })
  declarations(copy, dir)
}

compare()
