// In a fresh consumer only. Never change pnpm's installed files or its store.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'

const folder = 'type-check'
const pkg = `${folder}/node_modules/@kalfa/fabsh`
cpSync('node_modules/@kalfa/fabsh', pkg, { recursive: true, dereference: true })
const path = `${pkg}/dist/internal/read.d.ts`
const original = readFileSync(path, 'utf8')
const files = ['builder-consumer.ts', 'blind-consumer.ts', 'blind-follow.ts']
for (const file of files) copyFileSync(file, `${folder}/${file}`)

const loose = `export declare function read(...args: any[]): any;
export declare function hint(...args: any[]): any;
`
for (const [name, source] of Object.entries({ original, loose })) {
  writeFileSync(path, source)
  const run = spawnSync('node_modules/.bin/tsc', [
    '--noEmit', '--strict', '--exactOptionalPropertyTypes', '--noUncheckedIndexedAccess',
    '--target', 'es2024', '--module', 'nodenext', '--types', 'node',
    ...files.map(file => `${folder}/${file}`),
  ], { encoding: 'utf8', timeout: 30000 })
  if (run.error) throw run.error
  if (process.env.VERBOSE) process.stderr.write(run.stdout)
  if (name === 'original') assert.equal(run.status, 0, run.stdout + run.stderr)
  else {
    assert.equal(run.status, 2, run.stdout + run.stderr)
    const diagnostics = run.stdout.trim().split('\n')
    assert.ok(diagnostics.every(line => /blind-follow\.ts\(\d+,\d+\): error TS(2344|2578):/.test(line)), run.stdout)
    assert.match(run.stdout, /TS2344/)
    assert.match(run.stdout, /TS2578/)
  }
}
console.log('Both first consumers accepted any. The follow-up rejected it.')
