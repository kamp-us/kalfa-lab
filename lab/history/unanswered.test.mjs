import assert from 'node:assert/strict'
import test from 'node:test'
import { outcomes } from './history.ts'
import { agreesWith } from './outcome.laws.ts'

// One request ID per notebook, not per operation or per completed answer.
const request = (id, operation) => ({ id, operation, input: { text: ' ' } })
const issued = (call, delivery) => [
  { kind: 'call', message: `m${delivery}`, call },
  { kind: 'issued', source: `m${delivery}`, delivery, call },
]
const first = request('007', 'save')
const reply = { _tag: 'InvalidNote' }
const declined = [
  ...issued(first, 1),
  { kind: 'refusal', message: 'r', delivery: 1, call: first, reply },
  { kind: 'applied', source: 'r' },
]
const read = rows => outcomes('book', { notebook: 'book', rows })

test('a missing answer does not free an ID or its delivery', () => {
  const receipt = { ...first, outcome: { kind: 'refusal', reply } }
  for (const operation of ['save', 'search']) {
    const other = request('7', operation)
    const waiting = { ...other, outcome: { kind: 'unanswered' } }
    const sameId = issued(request('007', operation), 2)
    const distinct = issued(other, 2)
    for (const prefix of [declined, issued(first, 1)]) {
      assert.deepEqual(read([...prefix, ...sameId]), { kind: 'unknown' })
      assert.deepEqual(read([...sameId, ...prefix]), { kind: 'unknown' })
      const collision = [distinct[0], { ...distinct[1], delivery: 1 }]
      assert.deepEqual(read([...prefix, ...collision]), { kind: 'unknown' })
    }
    assert.deepEqual(read([...declined, ...distinct]), { kind: 'found', notebook: 'book', calls: [receipt, waiting] })
    assert.deepEqual(read([...distinct, ...declined]), { kind: 'found', notebook: 'book', calls: [waiting, receipt] })
    assert.equal(agreesWith({ notebook: 'book', ...receipt }, read(distinct)), 'inconclusive', 'whole request absent')
  }
})
