import test from 'node:test'
import assert from 'node:assert/strict'
import { agreesWith } from './outcome.laws.ts'

const call = (over = {}) => ({ id: '007', operation: 'save', input: { text: ' ' }, outcome: { kind: 'unanswered' }, ...over })
const receipt = (over = {}) => ({ notebook: 'N', id: '007', operation: 'save', input: { text: ' ' }, outcome: { kind: 'refusal', reply: { _tag: 'InvalidNote' } }, ...over })
const found = (calls, notebook = 'N') => ({ kind: 'found', notebook, calls })

test('example refusal against unanswered is inconclusive', () => {
  assert.equal(agreesWith(receipt(), found([call()])), 'inconclusive')
})

test('absent or malformed receipts are inconclusive', () => {
  const bads = [undefined, null, {}, { ...receipt(), notebook: '' }, { ...receipt(), id: 7 }, { ...receipt(), operation: '' }, { ...receipt(), outcome: { kind: 'success', reply: null, events: [] } }]
  for (const bad of bads) assert.equal(agreesWith(bad, found([call()])), 'inconclusive')
})

test('wrong notebook is inconclusive even when call matches', () => {
  assert.equal(agreesWith(receipt(), found([call()], 'OTHER')), 'inconclusive')
})

test('unknown report or absent ID is inconclusive', () => {
  assert.equal(agreesWith(receipt(), { kind: 'unknown' }), 'inconclusive')
  assert.equal(agreesWith(receipt(), found([call({ id: '008' })])), 'inconclusive')
})

test('wrong operation fails even while waiting', () => {
  assert.equal(agreesWith(receipt({ operation: 'load' }), found([call()])), 'fail')
})

test('deeply different input fails even while waiting', () => {
  assert.equal(agreesWith(receipt({ input: { text: '' } }), found([call()])), 'fail')
  assert.equal(agreesWith(receipt({ operation: 'edit', input: { tags: ['a', 'b'] } }), found([call({ operation: 'edit', input: { tags: ['b', 'a'] } })])), 'fail')
})

test('matching request while unanswered is inconclusive', () => {
  assert.equal(agreesWith(receipt(), found([call({ input: { text: ' ' } })])), 'inconclusive')
})

test('refusal reply must match wholly and kind must match', () => {
  const report = found([call({ outcome: { kind: 'refusal', reply: { _tag: 'InvalidNote' } } })])
  assert.equal(agreesWith(receipt(), report), 'pass')
  assert.equal(agreesWith(receipt({ outcome: { kind: 'refusal', reply: { _tag: 'Other' } } }), report), 'fail')
  assert.equal(agreesWith(receipt({ outcome: { kind: 'success', reply: { _tag: 'InvalidNote' } } }), report), 'fail')
})

test('success receipt compares the kind and the whole reply', () => {
  const report = found([call({ outcome: { kind: 'success', reply: { ok: [1, { x: null }] }, events: [] } })])
  const ok = receipt({ outcome: { kind: 'success', reply: { ok: [1, { x: null }] } } })
  assert.equal(agreesWith(ok, report), 'pass')
  assert.equal(agreesWith({ ...ok, outcome: { kind: 'success', reply: { ok: [1, { x: 0 }] } } }, report), 'fail')
  assert.equal(agreesWith({ ...ok, outcome: { kind: 'refusal', reply: ok.outcome.reply } }, report), 'fail')
})

test('unrelated waiting and refused neighbors do not mask results', () => {
  const neighbors = [call({ id: '101', operation: 'load', input: { q: 1 } }), call({ id: '102', input: { q: 2 }, outcome: { kind: 'refusal', reply: null } })]
  assert.equal(agreesWith(receipt(), found([neighbors[0], call({ outcome: { kind: 'refusal', reply: { _tag: 'InvalidNote' } } }), neighbors[1]])), 'pass')
  assert.equal(agreesWith(receipt({ input: { text: 'x' } }), found([call(), ...neighbors])), 'fail')
})

test('fresh non-replay case with nested fields and a success neighbor', () => {
  const fresh = { notebook: 'Lab-9', id: 'note-42', operation: 'append', input: { lines: ['a', { b: [true, null] }] }, outcome: { kind: 'success', reply: { version: 3, warnings: [] } } }
  const calls = [{ id: 'z-1', operation: 'append', input: { lines: [] }, outcome: { kind: 'unanswered' } }, { id: 'z-2', operation: 'append', input: { lines: ['x'] }, outcome: { kind: 'refusal', reply: 'busy' } }, { id: 'note-42', operation: 'append', input: { lines: ['a', { b: [true, null] }] }, outcome: { kind: 'success', reply: { version: 3, warnings: [] }, events: [] } }]
  const report = found(calls, 'Lab-9')
  const snapshot = structuredClone([fresh, report])
  assert.equal(agreesWith(fresh, report), 'pass')
  assert.equal(agreesWith({ ...fresh, notebook: 'Lab-10' }, report), 'inconclusive')
  assert.equal(agreesWith({ ...fresh, operation: 'replace' }, report), 'fail')
  assert.equal(agreesWith({ ...fresh, outcome: { kind: 'success', reply: { version: 3, warnings: ['late'] } } }, report), 'fail')
  assert.deepEqual([fresh, report], snapshot)
})
