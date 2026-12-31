import assert from 'node:assert/strict'
import test from 'node:test'
import { atRecipients } from './Save.laws.ts'
import { run } from './subject.mjs'

for (const actor of ['scout', 'noor']) {
  test(`The project changes notebooks while ${actor}'s Save waits`, async () => {
    const text = 'Check cart.ts'
    const trace = await run([
      ['bind', 'a1', 'notes', 'A'], ['bind', 'n1', 'notes', 'B'],
      ['bind', 'project', 'notes', 'C'],
      ['prepare', actor, 'project', 'notes', 'held', text],
      ['bind', 'project', 'notes', 'D'], ['reopen'],
      ['prepare', actor, 'project', 'notes', 'fresh', text],
      ['prepare', 'ada', 'project', 'notes', 'ada', text],
      ['prepare', 'ada', 'personal', 'notes', 'private', text],
      ['send', 'fresh'], ['send', 'held'], ['send', 'ada'], ['send', 'private'], ['reopen'],
    ])
    const { books, flows } = trace[0]
    const check = atRecipients(flows, books)
    const expected = [
      ['held', actor, flows.project, books.C, 3, 10],
      ['fresh', actor, flows.project, books.D, 6, 9],
      ['ada', 'ada', flows.project, books.D, 7, 11],
      ['private', 'ada', flows.a1, books.A, 8, 12],
    ]
    for (const [id, who, flow, notebook, start, sent] of expected) {
      for (let i = start; i < trace.length; i++) {
        const stage = i < sent ? 'held' : 'sent'
        const want = { id, actor: who, name: 'notes', text, flow, notebook, stage }
        assert.equal(check(want, trace[i]), 'pass', `${id} at ${i}`)
        assert.equal(check(want, JSON.parse(JSON.stringify(trace[i]))), 'pass')
      }
    }
    // A reply alone cannot tell these two apart. Demand independent evidence.
    assert.deepEqual(trace[9].result, { id: 7, text })
    assert.deepEqual(trace[10].result, trace[9].result)
    const want = { id: 'held', actor, name: 'notes', text, flow: flows.project, notebook: books.C, stage: 'sent' }
    const evidence = structuredClone(trace.at(-1))
    const { received, prepared } = evidence
    ;[received.C[0], received.D[0]] = [received.D[0], received.C[0]]
    assert.equal(check(want, evidence), 'fail')
    ;[received.C[0], received.D[0]] = [received.D[0], received.C[0]]
    assert.equal(check(want, evidence), 'pass')
    assert.equal(check(want, { ...evidence, received: { ...received, B: null } }), 'inconclusive')
    assert.equal(check(want, { ...evidence, received: { ...received, B: received.C } }), 'fail')
    assert.equal(check(want, { ...evidence, prepared: undefined }), 'inconclusive')
    prepared.project[0].actor = 'ada'
    assert.equal(check(want, evidence), 'fail')
  })
}
