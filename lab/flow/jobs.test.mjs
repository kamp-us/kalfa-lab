import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { comment, patch } from './replay.mjs'

// The same script and same comment must not make two jobs one job.
function job(t) {
  const dir = mkdtempSync(join(tmpdir(), 'overnight-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let offset = 0
  return (phase, exit, expected) => {
    const child = spawnSync(process.execPath, [join(import.meta.dirname, 'child.mjs'), dir, phase], {
      encoding: 'utf8', timeout: 30000,
    })
    assert.equal(child.status, exit, child.error?.message ?? child.stderr)
    const rows = readFileSync(join(dir, 'trace'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    const next = rows.slice(offset)
    offset = rows.length
    assert.deepEqual(next.map(([kind]) => kind), expected)
    return next
  }
}

test('two Overnight jobs verify the same patch, then recover in reverse order', t => {
  const jobs = [job(t), job(t)].map(play => {
    const [, repair] = play('receive', 17, ['repair', 'send'])
    const [lookup, entry, checks] = play('resume', 18, ['lookup', 'checks', 'send'])
    assert.deepEqual(lookup.slice(1), repair.slice(1))
    assert.deepEqual(entry[1], { comment, patch })
    assert.deepEqual(checks[1].target, ['verifier', 'verify'])
    return { play, repair, checks }
  })
  const recipients = jobs.flatMap(({ repair, checks }) => [repair[1].notebook, checks[1].notebook])
  assert.ok(recipients.every(id => typeof id === 'string' && id.length))
  assert.equal(new Set(recipients).size, 4)
  for (const { play, repair, checks } of jobs.reverse()) {
    const [first, second, [, report]] = play('finish', 0, ['lookup', 'lookup', 'return'])
    assert.deepEqual(first.slice(1), repair.slice(1))
    assert.deepEqual(second.slice(1), checks.slice(1))
    assert.deepEqual(report.statuses, ['done'])
    assert.deepEqual(report.findings, [checks[2].value])
    assert.deepEqual(play('finish', 0, ['return']), [['return', report]])
  }
})
