import test from 'node:test'
import assert from 'node:assert/strict'
import { outcomes } from './history.ts'
import { variants } from './variants.mjs'

test('the reused-delivery fault needs a collision, not just an invalid number', () => {
  const rows = (id, delivery) => {
    const call = { id, operation: 'save', input: null }
    return [{ kind: 'call', message: id, call }, { kind: 'issued', source: id, delivery, call }]
  }
  const wrong = facts => variants['reuse-delivery'](outcomes, 'book', facts)
  for (const n of [-1, 0, 0.5, '1', Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER]) {
    const facts = { notebook: 'book', rows: [...rows('a', 1), ...rows('b', n)] }
    assert.deepEqual(wrong(facts), outcomes('book', facts))
  }
  const collision = { notebook: 'book', rows: [...rows('a', 1), ...rows('b', 1)] }
  assert.equal(outcomes('book', collision).kind, 'unknown')
  assert.equal(wrong(collision).kind, 'found')
})
