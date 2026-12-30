import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { isDeepStrictEqual as equal } from 'node:util'
import { Effect } from 'effect'
import { comment, patch } from '../replay.mjs'
import { start } from './overnight.ts'
import { UnavailableValue, UnknownName } from './name-error.ts'

function job(t, edit = 'original') {
  const dir = mkdtempSync(join(import.meta.dirname, 'job-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let previous = 0
  return (phase, status = 0) => {
    const child = spawnSync(process.execPath, [join(import.meta.dirname, 'restart.mjs'), dir, phase, edit],
      { encoding: 'utf8', timeout: 30000 })
    assert.equal(child.status, status, child.stderr || String(child.error))
    const rows = readFileSync(join(dir, 'trace'), 'utf8').trimEnd().split('\n').map(line => JSON.parse(line))
    const added = rows.slice(previous)
    previous = rows.length
    return kind => added.filter(([k]) => k === kind).map(([, value]) => value)
  }
}

// The receiver and the public event can disagree with the sender or with each other.
const delivered = expected => observations => equal(observations.received, expected)
const announced = expected => observations => equal(observations.flagged, expected)
const both = (...laws) => observations => laws.every(law => law(observations))

test('recover two refusals on opposite sides of saving flag, then reopen twice', t => {
  const play = job(t)
  const [success] = play('receive')('return')
  assert.equal(success.findings[0].verdict, 'verified')
  const first = { commentId: 'second', reason: 'No reviewed patch for this revision' }
  const second = { commentId: 'third', reason: 'Missing context' }
  const before = play('before', 17)
  assert.deepEqual(before('map'), [first])
  assert.deepEqual(before('flag'), [])
  assert.deepEqual(before('send').map(x => x.request.target), [['repair', 'propose']])
  const resumed = play('resume')
  assert.deepEqual(resumed('lookup'), before('send'))
  assert.deepEqual(resumed('map'), [first])
  assert.deepEqual(resumed('evaluations'), [1])
  assert.deepEqual(resumed('send').map(x => x.request.input), [first])
  assert.deepEqual(resumed('return')[0].flagged, [first])
  const after = play('after', 18)
  assert.deepEqual(after('map'), [second])
  const [flag] = after('send').filter(x => x.request.target[1] === 'flag')
  assert.deepEqual(flag.request.input, second)
  assert.notEqual(flag.request.id, resumed('send')[0].request.id)
  const recovered = play('resume')
  assert.deepEqual(recovered('lookup').filter(x => x.request.target[1] === 'flag'), [flag])
  const [result] = recovered('return')
  assert.deepEqual(result.findings, success.findings)
  assert.deepEqual(result.statuses, ['done', 'done', 'done'])
  for (const again of [resumed, recovered, play('resume'), play('resume')]) {
    assert.deepEqual(again('repair'), [])
    if (again === resumed) continue
    assert.deepEqual(again('evaluations'), [0])
    for (const kind of ['flag', 'map', 'send']) assert.deepEqual(again(kind), [])
    assert.deepEqual(again('return'), [result])
  }

  const expected = [first, second]
  const observations = { received: [...resumed('flag'), ...after('flag')], flagged: result.flagged }
  const receipt = delivered(expected), event = announced(expected)
  assert.ok(both(receipt, event)(observations))
  const swapped = expected.toReversed()
  for (const wrong of [{ received: swapped }, { flagged: swapped }, { received: swapped, flagged: swapped }]) {
    const recording = { ...observations, ...wrong }
    assert.equal(both(receipt, event)(recording), false)
    assert.equal(receipt(recording), !wrong.received)
    assert.equal(event(recording), !wrong.flagged)
  }
})

test('edit just the source field: the changed string reaches Feedback after a real restart', t => {
  const play = job(t, 'revision')
  play('before', 17)
  const resumed = play('resume')
  const expected = [{ commentId: 'different revision', reason: 'No reviewed patch for this revision' }]
  assert.deepEqual(resumed('flag'), expected)
  assert.deepEqual(resumed('return')[0].flagged, expected)
})

test('the same named proposal is available on success but not on refusal', async t => {
  const parent = mkdtempSync(join(import.meta.dirname, 'reject-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const path = join(parent, 'unopened')
  const script = readFileSync(new URL('./overnight.fab', import.meta.url), 'utf8')
    .replace('-> @verifier:verify', '$proposal -> { patch: $proposal.patch, comment: .comment } -> @verifier:verify')
  const seen = []
  const services = {
    prepare: () => Effect.succeed(patch),
    inspect: input => Effect.sync(() => {
      seen.push(input)
      return { verdict: 'verified', evidence: 'Received proposal' }
    }),
    observe() {}, mapped() {}, received: () => assert.fail('unexpected flag'),
  }
  await start(join(parent, 'valid'), comment, services, script)
  assert.deepEqual(seen, [{ comment, patch }])
  const invalid = script.replace('reason: .reason', 'reason: $proposal.patch')
  assert.throws(() => start(path, comment, services, invalid), error =>
    error instanceof UnavailableValue && error.alias === 'proposal')
  assert.equal(existsSync(path), false)
  const absent = invalid.replace('$proposal -> { patch: $proposal.patch, comment: .comment } ', '')
  assert.throws(() => start(path, comment, services, absent), error =>
    error instanceof UnknownName && error.alias === 'proposal')
  assert.equal(existsSync(path), false)
  assert.deepEqual(seen, [{ comment, patch }])
})
