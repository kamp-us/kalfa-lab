import assert from 'node:assert/strict'
import { withMutation } from '../composition/mutate.mjs'
import { run } from './subject.mjs'
import { check } from './builder.mjs'

await check(run)
console.log('builder: 6 histories, 42 immediate snapshots')

// Alter live commands in a disposable sibling, never the returned snapshots.
async function control(from, to, failure) {
  await withMutation(import.meta.dirname, from, to, async other => {
    if (failure) {
      await assert.rejects(check(other.run), e => e.code === 'ERR_ASSERTION' && e.message.split('\n')[0].endsWith(': ' + failure))
      console.log('caught:', failure, to)
    } else {
      await check(other.run)
      console.log('accepted: reverse handler traversal')
    }
  })
}
await control('const job = yield* engine.launch', 'engine.definitions.reverse(); const job = yield* engine.launch')
await control("target.recover({_tag:'OutcomeUnknown', notebook, id})", 'target.client(id)', 'auditSends')
await control('scans.update(all => [...all, scan])', 'scans.update(all => all)', 'audit')
await control('return Effect.runPromise(client.outputs[name])',
  'await Effect.runPromise(client.outputs[name]); return Effect.runPromise(client.outputs[name])', 'reads')
