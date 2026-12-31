import assert from 'node:assert/strict'
import test from 'node:test'
import { outcomes } from './history.ts'

const call = { id: '007', operation: 'save', input: { text: ' ' } }
const changed = { ...call, input: { text: 'different' } }
const pending = (call, message, delivery) => [
  { kind: 'call', message, call }, { kind: 'issued', source: message, delivery, call },
]
const apply = { kind: 'applied', source: 'r' }
const read = rows => outcomes('book', structuredClone({ notebook: 'book', rows }))
const unknown = { kind: 'unknown' }

for (const kind of ['answer', 'refusal']) test(`check each ${kind} link without changing counts`, () => {
  const [request, sent] = pending(call, 'm', 1)
  const reply = { _tag: 'InvalidNote' }
  const answer = { kind, message: 'r', delivery: 1, call, reply, ...(kind === 'answer' ? { events: [] } : {}) }
  const first = [request, sent, answer, apply]
  const later = pending({ ...changed, id: '7' }, 'later', 2)
  const expected = kind === 'answer' ? { kind: 'success', reply, events: [] } : { kind, reply }
  const settled = { ...call, outcome: expected }
  assert.deepEqual(read(first), { kind: 'found', notebook: 'book', calls: [settled] })
  for (const extra of [[], later]) {
    const check = rows => assert.deepEqual(read([...rows, ...extra]), unknown)
    check([request, sent, { ...answer, delivery: 3 }, apply])
    check([request, sent, answer, { ...apply, source: 'missing' }])
    for (const wrong of [changed, { ...call, operation: 'search' }, { ...call, id: 'other' }]) {
      check([request, sent, { ...answer, call: wrong }, apply])
      check([request, { ...sent, call: wrong }])
    }
  }
  for (const invalid of [pending(changed, 'later', 2), pending(later[0].call, 'r', 2)]) {
    assert.deepEqual(read([...first, ...invalid]), unknown)
    assert.deepEqual(read([...invalid, ...first]), unknown)
  }
  // A correctly linked waiting request neither masks the answer nor borrows it.
  const waiting = { ...later[0].call, outcome: { kind: 'unanswered' } }
  assert.deepEqual(read([...first, ...later]), { kind: 'found', notebook: 'book', calls: [settled, waiting] })
})
