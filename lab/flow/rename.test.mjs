import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Effect } from 'effect'
import { localPrograms, startScript } from './host.ts'

const text = readFileSync(new URL('./overnight.fab', import.meta.url), 'utf8')
const first = { id: '41', body: 'check', revision: 'A', url: 'review' }
const second = { ...first, id: '42' }

test('renaming a verifier cannot strand a saved answer or admit another comment on the changed script', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'rename-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const steps = []
  const services = {
    prepare: () => Effect.succeed('fix'),
    inspect({ comment }) {
      steps.push(['checked', comment.id])
      return Effect.succeed({ verdict: 'verified', evidence: 'checked' })
    },
    observe(kind, request) { steps.push([kind, ...request.target]) },
  }
  let interrupted = false
  const room = { ...localPrograms(services), 'job.fab': text }
  const source = { tree: { '/': room }, path: '/job.fab', from: '/' }
  const run = item => startScript(dir, item, services, source, (alias, journal) => {
    steps.push(['open', alias])
    if (alias !== 'verifier' || interrupted) return journal
    return { ...journal, async appendFenced(stream, rows, expected) {
      const result = await journal.appendFenced(stream, rows, expected)
      if (!interrupted && rows.some(row => JSON.parse(row).record.msg?._tag === 'step_ok')) {
        interrupted = true
        return { _tag: 'journal_io', operation: 'append', uncertain: true, message: 'lost acknowledgement' }
      }
      return result
    } }
  })
  assert.deepEqual((await run(first)).statuses, ['pending'])
  assert.equal(interrupted, true)
  assert.deepEqual(steps.filter(([kind]) => kind === 'checked'), [['checked', '41']])
  steps.length = 0
  room['job.fab'] = text.replaceAll('verifier', 'reviewer')
  for (const item of [undefined, second]) {
    await assert.rejects(async () => run(item), e => Object.getPrototypeOf(e) === Error.prototype && /script changed/i.test(e.message))
    assert.deepEqual(steps, [])
  }
  room['job.fab'] = text
  const restored = await run(undefined)
  assert.deepEqual(restored.statuses, ['done'])
  assert.deepEqual(restored.findings.map(f => f.comment), [first])
  assert.deepEqual(steps.filter(([kind]) => kind !== 'open'), [['lookup', 'repair', 'propose'], ['lookup', 'verifier', 'verify']])
  assert.deepEqual((await run(second)).findings.map(f => f.comment), [first, second])
  assert.deepEqual(steps.filter(([kind]) => kind === 'checked'), [['checked', '42']])
})
