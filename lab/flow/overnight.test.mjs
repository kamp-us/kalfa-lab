import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual as equal } from 'node:util'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { localPrograms, startScript } from './host.ts'
import { comment, patch, verify } from './replay.mjs'

function room(t) {
  const root = mkdtempSync(join(tmpdir(), 'pr-flow-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return join(root, 'run')
}

test('missing NeedsDecision or sending a proposal to receive fails before opening a Program', t => {
  const dir = room(t)
  const prefix = `from . use feedback, repair, checks
    feedback as pr
    repair as repair
    checks as verifier
    on @pr#commented ( -> @repair:propose -> `
  for (const [end, problem] of [['@verifier:verify )', /error handler/],
    ['@pr:receive on NeedsDecision -> @pr:flag )', /success/]]) {
    const tree = { '/': { ...localPrograms({}), 'overnight.fab': prefix + end } }
    assert.throws(() => startScript(dir, comment, {}, { tree, path: '/overnight.fab', from: '/' }), error =>
      Error.isError(error) && Object.getPrototypeOf(error) === Error.prototype && problem.test(error.message))
    assert.equal(existsSync(dir), false)
  }
})

test('a different proposal cannot inherit passing evidence', () => {
  for (const changed of [{ comment: { ...comment, revision: 'other' }, patch }, { comment, patch: patch + 'x' }]) {
    assert.equal(verify(changed).verdict, 'blocked')
  }
})

// Compare the original request with the handler input and the saved reply with the next handler.
const handedOff = (...checks) => observations => checks.every(check => check(observations))
const requested = ({ repair }) => equal(repair, [comment])
const delivered = ({ checks }) => equal(checks, [{ comment, patch }])
const reported = ({ findings }) => equal(findings, [{ comment, verdict: 'verified',
  evidence: 'Extra input, reply and event fields reproduced. All 20 repair and review cases now pass.' }])

test('Can’s last comment: restart after repair, after verification and after a refusal', t => {
  const dir = room(t)
  let previous = 0
  function play(phase, expected) {
    const child = spawnSync(process.execPath, [join(import.meta.dirname, 'child.mjs'), dir, phase], {
      encoding: 'utf8', timeout: 30000,
    })
    assert.equal(child.status, expected, child.stderr || String(child.error))
    const rows = readFileSync(join(dir, 'trace'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    const added = rows.slice(previous)
    previous = rows.length
    return added
  }
  const first = play('receive', 17)
  assert.deepEqual(first.map(row => row[0]), ['repair', 'send'])
  assert.deepEqual(first[1][2], { kind: 'success', value: { comment, patch } })
  const second = play('resume', 18)
  assert.deepEqual(second.map(row => row[0]), ['lookup', 'checks', 'send'])
  assert.deepEqual(second[0].slice(1), first[1].slice(1))
  const third = play('finish', 0)
  assert.deepEqual(third.map(row => row[0]), ['lookup', 'lookup', 'return'])
  assert.deepEqual(third[1].slice(1), second[2].slice(1))
  const report = third[2][1]
  assert.deepEqual(report.statuses, ['done'])
  const observations = { repair: [first[0][1]], checks: [second[1][1]], findings: report.findings }
  const promises = [requested, delivered, reported]
  assert.ok(handedOff(...promises)(observations))
  for (const [i, field] of ['repair', 'checks', 'findings'].entries()) {
    const wrong = structuredClone(observations)
    const seen = wrong[field][0]
    if (field === 'repair') seen.body += ' changed'
    if (field === 'checks') seen.patch += ' changed'
    if (field === 'findings') seen.verdict = 'blocked'
    assert.equal(handedOff(...promises)(wrong), false)
    assert.equal(handedOff(...promises.filter((_, n) => n !== i))(wrong), true)
  }
  assert.deepEqual(play('receive', 0), [['return', report]])

  const refusal = play('another', 19)
  assert.deepEqual(refusal.map(row => row[0]), ['repair', 'send'])
  const resumed = play('finish', 0)
  assert.deepEqual(resumed.map(row => row[0]), ['lookup', 'send', 'return'])
  assert.deepEqual(resumed[0].slice(1), refusal[1].slice(1))
  const latest = resumed[2][1]
  assert.deepEqual(latest.statuses, ['done', 'done'])
  assert.deepEqual(latest.findings, report.findings)
  assert.deepEqual(latest.flagged, [{ _tag: 'NeedsDecision', comment: { ...comment, id: 'second', revision: 'different revision' },
    reason: 'No reviewed patch for this revision' }])
  assert.deepEqual(play('finish', 0), [['return', latest]])
  for (const { comment, verdict, evidence } of latest.findings) {
    t.diagnostic(`${comment.id}: ${verdict}. ${evidence}`)
  }
  for (const { comment, reason } of latest.flagged) t.diagnostic(`${comment.id}: flagged. ${reason}`)
})
