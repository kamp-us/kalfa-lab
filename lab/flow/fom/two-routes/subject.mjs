import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { plan } from './plan.mjs'
import { prepare, session, snapshot, evidence } from './runtime.mjs'
import { read } from '../remind/runtime.mjs'

// As in Remind, the observer only collects results. Every restart launches a
// fresh process with the script and next steps; only disk carries job state.
export async function record(request) {
  const {source, start} = request
  plan(source, start)
  const {notes, steps} = request
  const dir = mkdtempSync(join(import.meta.dirname, '.job-'))
  const snapshots = [], cuts = []
  try {
    await prepare(dir, notes)
    for (let i = 0; i < steps.length;) {
      let end = i + 1
      while (end < steps.length && steps[end].op !== 'restart') end++
      const file = join(dir, 'observations')
      writeFileSync(file, '')
      const child = spawnSync(process.execPath, [import.meta.filename, 'session'], {
        encoding:'utf8', timeout:30000,
        input:JSON.stringify({dir, source, start, steps:steps.slice(i, end)}),
      })
      if (![0, 73, 74].includes(child.status)) throw child.error ?? Error(child.stderr || `Worker exit ${child.status}`)
      const completed = readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
      snapshots.push(...completed)
      i += completed.length
      if (child.status) {
        cuts.push({index:i, queue:read(dir, 'queue'), checkpoints:read(dir, 'checkpoints')})
        snapshots.push(await snapshot(dir, child.status))
        i++
      }
      if (i !== end) throw Error('Incomplete session')
    }
    return {snapshots, raw:steps.length ? {...await evidence(dir), cuts} : undefined}
  } finally { rmSync(dir, {recursive:true, force:true}) }
}
export const run = async request => (await record(request)).snapshots

if (import.meta.main && process.argv[2] === 'session') {
  const {dir, source, start, steps} = JSON.parse(readFileSync(0, 'utf8'))
  await session(dir, source, start, steps)
}
