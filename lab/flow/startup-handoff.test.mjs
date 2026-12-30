import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { isDeepStrictEqual as equal } from 'node:util'
import { Effect } from 'effect'
import { localPrograms, startScript } from './host.ts'
import { NeedsDecision } from './overnight.ts'

// Same source and paths, new room contents. Even a correct flag can come from the wrong instance.
const text = `from . use feedback, repair, checks
feedback as inbox
feedback as triage
repair as worker
checks as judge
on @inbox#commented (
  -> @worker:propose
  -> @judge:verify
  on NeedsDecision -> @triage:flag
)`
const comment = { id: '007', body: 'extra fields', url: 'review', revision: 'new' }
const failure = { _tag: 'NeedsDecision', comment, reason: 'no patch' }

test('fresh jobs at the same path use the current Checks even when the verdict never changes', async t => {
  const entered = []
  const services = {
    prepare: () => Effect.succeed('patch'),
    inspect: () => assert.fail('the host is not the verifier'),
    observe() {},
  }
  const room = { ...localPrograms(services), 'night.fab': text }
  const source = { tree: { '/work': room }, path: '/work/night.fab', from: '/work' }
  const verifier = name => localPrograms({ ...services, inspect(input) {
    entered.push([name, input])
    return Effect.succeed({ verdict: 'verified', evidence: 'same' })
  } }).checks
  const a = verifier('A'), b = verifier('B')
  for (const [checks, name] of [[a, 'A'], [b, 'B'], [a, 'A']]) {
    const dir = mkdtempSync(join(tmpdir(), 'selected-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    room.checks = checks
    const result = await startScript(dir, comment, services, source)
    assert.deepEqual(result.findings, [{ comment, verdict: 'verified', evidence: 'same' }])
    assert.deepEqual(entered.splice(0), [[name, { comment, patch: 'patch' }]])
  }
})

const correctRoom = ({ entered, room }) => equal(entered, [[room, comment]])
const correctDelivery = ({ inbox, triage }) => equal(inbox, [['receive', comment]]) && equal(triage, [['flag', failure]])
const sent = (...checks) => evidence => checks.every(check => check(evidence))

async function calls(journal) {
  const log = await journal.read(JSON.stringify(['Feedback', 'log']), 0)
  assert.equal(log._tag, 'read')
  return log.entries.flatMap(({ record }) => {
    const msg = JSON.parse(record).record.msg
    return msg?._tag === 'call' ? [[msg.operation, msg.input]] : []
  })
}

test('a new tree at the same path supplies its own Repair and flags only triage', async t => {
  for (const room of ['A', 'B']) {
    const dir = mkdtempSync(join(tmpdir(), 'refused-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const entered = [], journals = new Map()
    const services = {
      prepare(input) {
        entered.push([room, input])
        return Effect.fail(new NeedsDecision({ comment: input, reason: failure.reason }))
      },
      inspect: () => assert.fail('a refusal reached Checks'),
      observe() {},
    }
    const tree = { '/work': { 'night.fab': text, ...localPrograms(services) } }
    const result = await startScript(dir, comment, services, { tree, path: '/work/night.fab', from: '/work' },
      (alias, journal) => { journals.set(alias, journal); return journal })
    assert.deepEqual(result, { statuses: ['done'], findings: [], flagged: [failure] })
    assert.ok(journals.has('inbox') && journals.has('triage'))
    const evidence = { entered, room, inbox: await calls(journals.get('inbox')), triage: await calls(journals.get('triage')) }
    const delivered = sent(correctRoom, correctDelivery)
    assert.ok(delivered(evidence), JSON.stringify(evidence))
    const recorded = structuredClone(evidence)
    assert.ok(delivered(recorded))
    const stale = { ...recorded, entered: [['other', comment]] }
    const duplicate = { ...recorded, inbox: [...recorded.inbox, ['flag', failure]] }
    assert.ok(!delivered(stale) && sent(correctDelivery)(stale))
    assert.ok(!delivered(duplicate) && sent(correctRoom)(duplicate))
    assert.equal(delivered({ ...stale, inbox: duplicate.inbox }), false)
  }
})
