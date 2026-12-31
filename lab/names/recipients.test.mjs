import assert from 'node:assert/strict'
import test from 'node:test'
import { atRecipients } from './Save.laws.ts'
import { run } from './subject.mjs'

const text = 'Check cart.ts'
const prepare = (who, id, where = 'project') => ['prepare', who, where, 'notes', id, text]
const expected = (flow, id, actor, notebook) => ({ id, actor, name: 'notes', text, flow, notebook })

for (const actor of ['scout', 'noor']) {
  test(`The project changes notebooks while ${actor}'s Save waits`, async () => {
    const trace = await run([
      ['bind', 'a1', 'notes', 'A'], ['bind', 'n1', 'notes', 'B'], ['bind', 'project', 'notes', 'C'],
      prepare(actor, 'held'), ['bind', 'project', 'notes', 'D'], ['reopen'],
      prepare(actor, 'fresh'), prepare('ada', 'ada'), prepare('ada', 'private', 'personal'),
      ['send', 'fresh'], ['send', 'held'], ['send', 'ada'], ['send', 'private'], ['reopen'],
    ])
    const { books, flows } = trace[0]
    const check = atRecipients(flows, books)
    const prepared = [
      expected(flows.project, 'held', actor, books.C),
      expected(flows.project, 'fresh', actor, books.D),
      expected(flows.project, 'ada', 'ada', books.D),
      expected(flows.a1, 'private', 'ada', books.A),
    ]
    const sent = ['fresh', 'held', 'ada', 'private']
    // Count every call since the fresh stores opened, even before the first Save.
    for (const [i, snapshot] of trace.entries()) {
      const count = [3, 6, 7, 8].filter(start => i >= start).length
      const plan = { prepared: prepared.slice(0, count), sent: sent.slice(0, Math.max(0, i - 8)) }
      assert.equal(check(plan, snapshot), 'pass', `action ${i}`)
      assert.equal(check(plan, JSON.parse(JSON.stringify(snapshot))), 'pass', `replay ${i}`)
    }
    // A reply alone cannot tell these two apart. Demand independent evidence.
    assert.deepEqual(trace[9].result, { id: 7, text })
    assert.deepEqual(trace[10].result, trace[9].result)
    const plan = { prepared, sent }
    const evidence = structuredClone(trace.at(-1))
    const { received } = evidence
    const inB = B => check(plan, { ...evidence, received: { ...received, B } })
    assert.equal(inB([{ id: 'unexpected', text }]), 'fail')
    assert.equal(inB(received.C), 'fail')
    assert.equal(inB(null), 'inconclusive')
    assert.equal(check(plan, { ...evidence, prepared: undefined }), 'inconclusive')
    ;[received.C[0], received.D[0]] = [received.D[0], received.C[0]]
    assert.equal(check(plan, evidence), 'fail')
    ;[received.C[0], received.D[0]] = [received.D[0], received.C[0]]
    assert.equal(check(plan, evidence), 'pass')
    evidence.prepared.project[0].actor = 'ada'
    assert.equal(check(plan, evidence), 'fail')
  })

  test(`A later binding cannot give ${actor}'s unbound request a destination`, async () => {
    const snapshots = await run([
      prepare(actor, 'early'), ['bind', 'project', 'notes', 'D'], ['reopen'],
      ['send', 'early'], prepare(actor, 'late'), ['send', 'late'],
      ['bind', 'project', 'notes', 'C'], ['send', 'early'], ['reopen'],
    ])
    const { flows, books } = snapshots[0]
    const check = atRecipients(flows, books)
    const early = expected(flows.project, 'early', actor, null)
    const late = expected(flows.project, 'late', actor, books.D)
    assert.equal(snapshots[0].result, 'unbound')
    assert.equal(snapshots[3].result, 'unbound')
    assert.equal(snapshots[7].result, 'unbound')
    assert.deepEqual(snapshots[5].result, { id: 7, text })
    for (const [i, snapshot] of snapshots.entries()) {
      // Trying an unbound ID isn't permission to issue a new Save.
      const plan = { prepared: i < 4 ? [early] : [early, late], sent: i < 5 ? [] : ['late'] }
      assert.equal(check(plan, snapshot), 'pass')
      const replay = JSON.parse(JSON.stringify(snapshot))
      assert.equal(check(plan, replay), 'pass')
      replay.received.D.push({ id: 'early', text })
      assert.equal(check(plan, replay), 'fail')
      delete replay.received.D
      assert.equal(check(plan, replay), 'inconclusive')
    }
  })
}
