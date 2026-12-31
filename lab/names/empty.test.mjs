import assert from 'node:assert/strict'
import test from 'node:test'
import { atRecipients } from './Save.laws.ts'
import { run } from './subject.mjs'

// Prepare accepts text that Save may refuse. Keep it held: this example
// checks routing, not the later InvalidNote answer.
for (const text of ['', ' ', '\t']) {
  test(`a held ${JSON.stringify(text)} cannot hide another request`, async () => {
    const [start, , , sent, reopened] = await run([
      ['bind', 'project', 'notes', 'C'],
      ['prepare', 'scout', 'project', 'notes', 'blank', text],
      ['prepare', 'noor', 'project', 'notes', 'good', 'Check cart.ts'],
      ['send', 'good'], ['reopen'],
    ])
    const { flows, books } = start
    const check = atRecipients(flows, books)
    const target = { name: 'notes', flow: flows.project, notebook: books.C }
    const plan = { prepared: [
      { ...target, id: 'blank', actor: 'scout', text },
      { ...target, id: 'good', actor: 'noor', text: 'Check cart.ts' },
    ], sent: ['good'] }
    for (const snapshot of [sent, reopened]) {
      assert.equal(check(plan, snapshot), 'pass')
      const copy = structuredClone(snapshot)
      copy.received.B.push(copy.received.C.pop())
      assert.equal(check(plan, copy), 'fail')
      const leaked = structuredClone(snapshot)
      leaked.received.C.push({ id: 'blank', text })
      assert.equal(check(plan, leaked), 'fail')
      delete leaked.received.C[1].text
      assert.equal(check(plan, leaked), 'inconclusive')
    }
  })
}
