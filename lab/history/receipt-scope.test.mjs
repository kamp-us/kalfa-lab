import assert from 'node:assert/strict'
import test from 'node:test'
import { agreesWith } from './outcome.laws.ts'

// Same ID, input and bytes in two notebooks. Only the address or one nested field changes.
test('scope first, then request, then answer, including while a neighbor waits', () => {
  const request = { id: '007', operation: 'save', input: { options: { draft: 'a', revision: 2 } } }
  const reply = { note: { id: 7, text: 'same' } }
  const receipt = { notebook: '007', ...request, outcome: { kind: 'success', reply } }
  const changed = { ...receipt, input: { options: { draft: 'a', revision: 3 } } }
  const other = { ...request, id: '7', outcome: { kind: 'unanswered' } }
  for (const pending of [false, true]) {
    const outcome = pending ? { kind: 'unanswered' } : { kind: 'success', reply, events: [] }
    const call = { ...request, outcome }
    for (const calls of [[call], [other, call]]) {
      const report = structuredClone({ kind: 'found', notebook: '007', calls })
      assert.equal(agreesWith(receipt, report), pending ? 'inconclusive' : 'pass')
      assert.equal(agreesWith(changed, report), 'fail')
      assert.equal(agreesWith(receipt, { ...report, notebook: '7' }), 'inconclusive')
      assert.equal(agreesWith(changed, { ...report, notebook: '7' }), 'inconclusive')
      const altered = { kind: 'success', reply: { note: { ...reply.note, extra: 1 } } }
      assert.equal(agreesWith({ ...receipt, outcome: altered }, report), pending ? 'inconclusive' : 'fail')
    }
  }
})
