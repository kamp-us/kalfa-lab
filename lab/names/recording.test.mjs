import assert from 'node:assert/strict'
import test from 'node:test'
import { run } from './subject.mjs'
import { atRecipients } from './Save.laws.ts'

const save = ['prepare', 'scout', 'project', 'notes', 'first', 'Check cart.ts']
const actions = [['bind', 'project', 'notes', 'C'], save, ['send', 'first']]

for (const [kind, first, second] of [['books', 'C', 'D'], ['flows', 'project', 'a1']]) {
  test(`editing a later snapshot cannot change earlier ${kind}`, async () => {
    const [before, during, after] = await run(actions)
    const original = structuredClone(before[kind])
    during[kind][first] = 'changed'
    assert.deepEqual(before[kind], original)
    assert.deepEqual(after[kind], original)
  })

  test(`compare recorded ${kind} to the original addresses, even after reopen`, async () => {
    const [start, , sent, reopened] = await run([...actions, ['reopen']])
    const check = atRecipients(start.flows, start.books)
    const want = {
      prepared: [{ id: 'first', actor: 'scout', name: 'notes', text: 'Check cart.ts',
        flow: start.flows.project, notebook: start.books.C }],
      sent: ['first'],
    }
    const outside = { ...want.prepared[0], notebook: 'not-in-the-plan' }
    assert.equal(check({ ...want, prepared: [outside] }, sent), 'inconclusive')
    for (const slot of [first, second]) {
      const incomplete = structuredClone(reopened)
      delete incomplete[kind][slot]
      assert.equal(check(want, incomplete), 'inconclusive', `missing ${kind}.${slot}`)
    }
    const altered = structuredClone(reopened)
    const slots = altered[kind]
    assert.equal(check(want, sent), 'pass')
    assert.equal(check(want, altered), 'pass')
    ;[slots[first], slots[second]] = [slots[second], slots[first]]
    assert.equal(check(want, altered), 'fail')
    delete altered[kind]
    assert.equal(check(want, altered), 'inconclusive')
    assert.equal(check(want, reopened), 'pass')
  })
}
