import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { run } from './subject.mjs'
import { check } from './builder.mjs'

await check(run)
console.log('builder: 6 histories, 42 immediate snapshots')

// Alter live commands in a disposable sibling, never the returned snapshots.
async function control(from, to, failure) {
  const source = readFileSync('runtime.mjs', 'utf8')
  assert.equal(source.split(from).length, 2)
  const copy = mkdtempSync(join(import.meta.dirname, '../two-routes-control-'))
  try {
    for (const file of ['subject.mjs', 'plan.mjs']) copyFileSync(file, join(copy, file))
    writeFileSync(join(copy, 'runtime.mjs'), source.replace(from, to))
    const other = await import(pathToFileURL(join(copy, 'subject.mjs')))
    if (failure) {
      await assert.rejects(check(other.run), e => e.code === 'ERR_ASSERTION' && e.message.split('\n')[0].endsWith(': ' + failure))
      console.log('caught:', failure, to)
    } else {
      await check(other.run)
      console.log('accepted: reverse handler traversal')
    }
  } finally { rmSync(copy, {recursive:true, force:true}) }
}
await control('of definitions)', 'of definitions.toReversed())')
await control("target.recover({_tag:'OutcomeUnknown', notebook, id})", 'target.client(id)', 'auditSends')
await control('scans.update(all => [...all, scan])', 'scans.update(all => all)', 'audit')
await control('return Effect.runPromise(client.outputs[name])',
  'await Effect.runPromise(client.outputs[name]); return Effect.runPromise(client.outputs[name])', 'reads')
