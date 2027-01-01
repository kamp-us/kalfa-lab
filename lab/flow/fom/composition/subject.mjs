import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { plan } from './plan.mjs'
import { prepare, externalEdit, read } from './programs.mjs'
import { session, snapshot, evidence } from './runtime.mjs'

// Parent retains observations, never a running caller. Child receives no book
// contents, old observations, or previously computed requests on restart.
export async function record({source, start, books, steps}) {
  const {audit} = plan(source, start, books)
  const dir = mkdtempSync(join(import.meta.dirname, '.job-'))
  const snapshots = [], cuts = []
  try {
    await prepare(dir, books)
    let crashed = false
    for (let i = 0; i < steps.length;) {
      if (crashed && steps[i].op !== 'restart') {
        const step = steps[i++]
        if (['add', 'archive'].includes(step.op)) await externalEdit(dir, step)
        else if (step.op !== 'inspect') throw Error('Restart required')
        snapshots.push(await snapshot(dir, audit))
        continue
      }
      let end = i + 1
      while (end < steps.length && steps[end].op !== 'restart') end++
      const file = join(dir, 'observations')
      writeFileSync(file, '')
      const child = spawnSync(process.execPath, [import.meta.filename, 'session'], {
        encoding: 'utf8', timeout: 30000,
        input: JSON.stringify({dir, source, start, steps: steps.slice(i, end)}),
      })
      if (![0, 71, 72, 73, 74].includes(child.status)) throw child.error ?? Error(child.stderr || `Worker exit ${child.status}`)
      const completed = readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
      snapshots.push(...completed)
      i += completed.length
      crashed = child.status !== 0
      if (crashed) {
        cuts.push({index:i, queue:read(dir, 'queue'), checkpoints:read(dir, 'checkpoints')})
        snapshots.push(await snapshot(dir, audit, child.status))
        i++
      } else if (i !== end) throw Error('Incomplete session')
    }
    return { snapshots, raw: steps.length ? {...await evidence(dir, audit), cuts} : undefined }
  } finally { rmSync(dir, {recursive: true, force: true}) }
}
export const run = async request => (await record(request)).snapshots

if (import.meta.main && process.argv[2] === 'session') {
  const {dir, source, start, steps} = JSON.parse(readFileSync(0, 'utf8'))
  await session(dir, source, start, steps)
}
