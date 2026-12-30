import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Effect } from 'effect'
import { localPrograms, startScript } from './host.ts'

const text = `from . use feedback, repair, checks
feedback as pr
repair as repair
checks as verifier
checks as backup
on @pr#commented (
  -> @repair:propose
  -> @backup:verify
  on NeedsDecision -> @pr:flag
)`
const comment = { id: '41', body: 'check', revision: 'A', url: 'review' }

async function checksCalls(journal) {
  const log = await journal.read(JSON.stringify(['Checks', 'log']), 0)
  assert.equal(log._tag, 'read')
  return log.entries.flatMap(({ record }) => {
    const msg = JSON.parse(record).record.msg
    return msg?._tag === 'call' ? [msg.operation] : []
  })
}

test('restart looks up the saved answer on backup, not the first Checks notebook', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'backup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const steps = [], journals = new Map()
  const services = {
    prepare() { steps.push(['prepare']); return Effect.succeed('fix') },
    inspect() { steps.push(['inspect']); return Effect.succeed({ verdict: 'verified', evidence: 'checked' }) },
    observe(kind, request, outcome) { steps.push([kind, ...request.target, outcome.kind]) },
  }
  const room = { ...localPrograms(services), 'job.fab': text }
  const source = { tree: { '/': room }, path: '/job.fab', from: '/' }
  let interrupted = false
  const run = item => startScript(dir, item, { observe: services.observe }, source, (alias, journal) => {
    journals.set(alias, journal)
    if (alias !== 'backup' || interrupted) return journal
    return { ...journal, async appendFenced(stream, rows, expected) {
      const result = await journal.appendFenced(stream, rows, expected)
      if (!interrupted && rows.some(row => JSON.parse(row).record.msg?._tag === 'step_ok')) {
        assert.equal(result._tag, 'appended')
        interrupted = true
        return { _tag: 'journal_io', operation: 'append', uncertain: true, message: 'lost acknowledgement' }
      }
      return result
    } }
  })

  assert.deepEqual((await run(comment)).statuses, ['pending'])
  assert.equal(interrupted, true)
  assert.deepEqual(steps.splice(0), [
    ['prepare'], ['send', 'repair', 'propose', 'success'],
    ['inspect'], ['send', 'backup', 'verify', 'unknown'],
  ])
  const restored = await run()
  assert.deepEqual(steps.splice(0), [['lookup', 'repair', 'propose', 'success'], ['lookup', 'backup', 'verify', 'success']])
  assert.deepEqual(restored.statuses, ['done'])
  assert.deepEqual(restored.findings, [{ comment, verdict: 'verified', evidence: 'checked' }])
  assert.deepEqual(await run(), restored)
  assert.deepEqual(steps, [])
  assert.deepEqual(await checksCalls(journals.get('backup')), ['verify'])
  assert.deepEqual(await checksCalls(journals.get('verifier')), [])
})
