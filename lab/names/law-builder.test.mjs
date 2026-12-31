import assert from 'node:assert/strict'
import test from 'node:test'
import { atRecipients } from './law-subject.mjs'

const flows = { project: 'p', personal: 's', idle: 'i' }
const books = { A: 'one', B: 'two', C: 'three' }
const check = atRecipients(flows, books)
const unbound = { id: 'early', actor: 'ada', name: 'notes', text: 'before bind', notebook: null }
const first = { id: 'first', actor: 'noor', name: 'notes', text: 'draft', notebook: 'one' }
const later = { ...first, id: 'later', actor: 'scout', text: 'revision' }
const held = { ...first, id: 'held', name: 'other', notebook: 'two' }
const plan = {
  prepared: [{ flow: 'p', ...unbound }, { flow: 'p', ...first }, { flow: 's', ...held }, { flow: 'p', ...later }],
  sent: ['later', 'first'],
}
const delivery = ({ id, text }) => ({ id, text })
const evidence = {
  flows: { idle: 'i', personal: 's', project: 'p' }, books: { C: 'three', B: 'two', A: 'one' },
  prepared: { project: [unbound, first, later], personal: [held], idle: [] },
  received: { A: [delivery(later), delivery(first)], B: [], C: [] },
  result: { id: 'unrelated', text: 'not a journal' },
}

test('preparation and delivery follow separate orders, independent of result and key order', () => {
  assert.equal(check(plan, evidence), 'pass')
  assert.equal(check(plan, JSON.parse(JSON.stringify(evidence))), 'pass')
})

test('initial identities are copied, including arbitrary slot names', () => {
  const f = { '': 'p' }, b = { ['__proto__']: 'one' }
  const verify = atRecipients(f, b)
  const snapshot = { flows: { ...f }, books: { ...b }, prepared: { '': [unbound] }, received: { ['__proto__']: [] } }
  f[''] = 'other'
  b.__proto__ = 'changed'
  assert.equal(verify({ prepared: [{ flow: 'p', ...unbound }], sent: [] }, snapshot), 'pass')
})

for (const [label, change] of [
  ['unexpected preparation in idle flow', e => e.prepared.idle.push({ ...held, id: 'new' })],
  ['unexpected delivery in empty book', e => e.received.C.push({ id: 'new', text: 'draft' })],
  ['unbound delivery after binding', e => e.received.A.push(delivery(unbound))],
  ['unbound leak elsewhere', e => e.received.C.push(delivery(unbound))],
  ['missing unbound preparation', e => e.prepared.project.shift()],
  ['retroactive binding', e => e.prepared.project[0].notebook = 'one'],
  ['held delivery', e => e.received.B.push(delivery(held))],
  ['duplicate preparation', e => e.prepared.personal.push(held)],
  ['duplicate delivery', e => e.received.A.push(delivery(first))],
  ['wrong flow', e => e.prepared.idle.push(e.prepared.personal.pop())],
  ['wrong book', e => e.received.B.push(e.received.A.pop())],
  ['preparation order', e => e.prepared.project.reverse()],
  ['delivery order', e => e.received.A.reverse()],
  ['missing sent entry', e => e.received.A.pop()],
  ['wrong actor', e => e.prepared.project[1].actor = 'ada'],
  ['wrong name', e => e.prepared.personal[0].name = 'notes'],
  ['wrong delivered text', e => e.received.A[0].text = 'draft'],
  ['changed flow address', e => e.flows.idle = 'replacement'],
  ['changed book address', e => e.books.C = 'replacement'],
]) {
  test(`fail: ${label}`, () => {
    const copy = structuredClone(evidence)
    change(copy)
    assert.equal(check(plan, copy), 'fail')
  })
}

test('missing or malformed evidence takes priority over a known leak', () => {
  const leak = structuredClone(evidence)
  leak.received.B.push(delivery(held))
  assert.equal(check(plan, { ...leak, flows: undefined }), 'inconclusive')
  assert.equal(check(plan, { ...leak, prepared: undefined }), 'inconclusive')
  delete leak.received.C
  assert.equal(check(plan, leak), 'inconclusive')
  leak.received.C = [{ id: 'new', text: 42 }]
  assert.equal(check(plan, leak), 'inconclusive')
})

test('invalid plans cannot establish a verdict', () => {
  for (const sent of [['early'], ['unknown'], ['first', 'first']]) {
    assert.equal(check({ ...plan, sent }, evidence), 'inconclusive')
  }
  assert.equal(check({ ...plan, prepared: [...plan.prepared, plan.prepared[0]] }, evidence), 'inconclusive')
  assert.equal(check({ prepared: [{ flow: 'absent', ...held }], sent: [] }, evidence), 'inconclusive')
  assert.equal(check({ prepared: [{ flow: 'p', ...held, actor: 'unknown' }], sent: [] }, evidence), 'inconclusive')
})
