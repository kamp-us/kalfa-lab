import assert from 'node:assert/strict'
import test from 'node:test'
import { atRecipients } from './Save.laws.ts'
import { run } from './subject.mjs'

// The original flow never gets this name. No failed send or other lookup
// should come between changing representative and trying the missing ID.
for (const [from, to] of [['a1', 'a2'], ['a2', 'a1']]) {
  for (const name of ['notes', 'other']) {
    test(`${from} to ${to}: only a new ${name} request can use the new flow`, async () => {
      const text = 'cart.ts'
      const ask = id => ['prepare', 'ada', 'personal', name, id, text]
      const setup = from === 'a1' ? [] : [['represent', from]]
      const trace = await run([
        ...setup, ['bind', to, name, 'B'], ask('early'), ['represent', to], ['send', 'early'],
        ask('fresh'), ['send', 'fresh'], ['reopen'], ['send', 'early'],
      ])
      const { flows, books } = trace[0]
      const check = atRecipients(flows, books)
      const early = { id: 'early', actor: 'ada', name, text, notebook: null, flow: flows[from] }
      const fresh = { ...early, id: 'fresh', notebook: books.B, flow: flows[to] }
      const [miss, , refused, prepared, sent, reopened, repeated] = trace.slice(setup.length + 1)
      assert.equal(miss.result, 'unbound')
      assert.equal(refused.result, 'unbound')
      assert.equal(check({ prepared: [early], sent: [] }, refused), 'pass')
      assert.equal(check({ prepared: [early, fresh], sent: [] }, prepared), 'pass')
      assert.deepEqual(sent.result, { id: 7, text })
      assert.equal(repeated.result, 'unbound')
      for (const snapshot of [sent, reopened, repeated]) {
        assert.equal(check({ prepared: [early, fresh], sent: ['fresh'] }, snapshot), 'pass')
      }
    })
  }
}
