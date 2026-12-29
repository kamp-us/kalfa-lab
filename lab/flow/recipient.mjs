import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileJournal } from '@kampus/tea/node'
import { Effect } from 'effect'
import first from './comment.json' with { type: 'json' }
import { start } from './host.ts'
import { Checks } from './overnight.ts'

async function readChecks(journal) {
  const log = await journal.read(JSON.stringify([Checks.name, 'log']), 0)
  if (log._tag !== 'read') throw new Error('Cannot read Checks journal')
  const rows = log.entries.map(entry => JSON.parse(entry.record).record)
  if (rows[0]?._tag !== 'birth') throw new Error('Missing Checks birth record')
  const accepted = rows
    .filter(row => row._tag === 'message' && row.msg._tag === 'call' && row.msg.operation === 'verify')
    .map(({ msg: { id, input } }) => ({ id, input }))
  return { notebook: rows[0].state.notebook, accepted }
}

export async function trace(gap) {
  const directory = mkdtempSync(join(import.meta.dirname, 'recipient-'))
  const snapshots = []

  async function run(book, item, interrupt = false) {
    const journal = fileJournal(join(directory, `checks-${book}`), { fenced: true })
    const wrap = (alias, store) => alias === 'checks' ? journal : store
    const repairs = [], checks = [], attempts = []
    const stop = new Error('Interrupted after Repair answered')
    const services = {
      prepare(comment) {
        repairs.push(structuredClone(comment))
        return Effect.succeed('same patch')
      },
      inspect(proposal) {
        checks.push(structuredClone(proposal))
        return Effect.succeed({ verdict: 'verified', evidence: 'same verdict' })
      },
      observe(kind, request, outcome) {
        attempts.push(structuredClone({ kind, request, outcome }))
        if (interrupt && request.target[0] === 'repair' && outcome.kind === 'success') throw stop
      },
    }
    let report = null
    try {
      report = await start(directory, item, services, undefined, wrap)
    } catch (error) {
      if (error !== stop) throw error
    }
    snapshots.push({ book, ...await readChecks(journal), repairs, checks, attempts, report: structuredClone(report) })
  }

  try {
    await run('A', first, true)
    if (gap) await run('B')
    await run('B', { ...first, id: 'second' })
    await run('A')
    await run('A')
    await run('B')
    return snapshots
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
