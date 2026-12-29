import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect } from 'effect'
import { observe, observeSave } from './live.ts'
import { matchesRequest, matchesReceipt, announcedOnce, onSave, saved } from './Save.laws.ts'

const receipt = { id: '007', operation: 'save', input: { text: 'milk' }, reply: { id: 7, text: 'milk' } }

const correct = { ...receipt, events: [{ name: 'saved', data: receipt.reply }] }

const extra = value => ({ ...value, extra: false })
const extendedEvent = [{ name: 'saved', data: extra(receipt.reply) }]
for (const [where, change, expected] of [
  ['input', { input: extra(receipt.input) }, ['fail', 'pass', 'pass']],
  ['reply', { reply: extra(receipt.reply) }, ['pass', 'fail', 'fail']],
  ['event data', { events: extendedEvent }, ['pass', 'pass', 'fail']],
  ['reply and event data', { reply: extra(receipt.reply), events: extendedEvent }, ['pass', 'fail', 'pass']],
]) {
  test(`extra field in ${where}: compare complete values independently`, () => {
    const call = { ...correct, ...change }
    assert.deepEqual([matchesRequest, matchesReceipt, announcedOnce].map(check => onSave(check)(receipt, call)), expected)
    assert.equal(saved(receipt, call), 'fail')
  })
}

test('copies and key order do not change a Save', () => {
  const call = structuredClone(correct)
  call.reply = { text: 'milk', id: 7 }
  assert.equal(saved(receipt, call), 'pass')
})

test('a present JSON reply can disprove both promises', () => {
  for (const reply of [null, 0, { id: 7 }, { text: 'milk', id: '7' }]) {
    const call = { ...correct, reply }
    assert.equal(saved(receipt, call), 'fail')
    assert.equal(onSave(matchesReceipt)(receipt, call), 'fail')
    assert.equal(onSave(announcedOnce)(receipt, call), 'fail')
  }
})

test('the right request ID with the wrong input contradicts the caller', () => {
  for (const input of [{ text: 'rice' }, null, { text: 42 }]) {
    const call = { ...correct, input }
    assert.equal(saved(receipt, call), 'fail')
    assert.equal(onSave(matchesRequest)(receipt, call), 'fail')
    assert.equal(onSave(matchesReceipt, announcedOnce)(receipt, call), 'pass')
  }
})

test('capture the input at handler entry even if the handler edits it back', () => {
  const watched = observeSave(input => {
    input.text = 'milk'
    return Effect.succeed(receipt.reply)
  }, () => {})
  Effect.runSync(watched.run({ text: 'rice' }))
  const live = { id: receipt.id, operation: 'save', ...watched.observation(), events: correct.events }
  assert.deepEqual(live.input, { text: 'rice' })
  assert.equal(saved(receipt, live), 'fail')
  assert.equal(onSave(matchesReceipt, announcedOnce)(receipt, live), 'pass')
})

test('missing fields or a different request are not evidence about this Save', () => {
  for (const key of ['reply', 'input', 'operation', 'events', 'id']) {
    const call = { ...correct }
    delete call[key]
    assert.equal(saved(receipt, call), 'inconclusive')
  }
  assert.equal(saved(receipt, { ...correct, id: '7' }), 'inconclusive')
})

test('a complete but wrong event is a violation, not missing evidence', () => {
  for (const event of [
    { name: 'restored', data: receipt.reply }, // same schema, different event
    { name: 'archived', data: { id: 7 } },
    { name: 'saved', data: null },
  ]) {
    const call = { ...receipt, events: [event] }
    assert.equal(saved(receipt, call), 'fail')
    assert.equal(onSave(announcedOnce)(receipt, call), 'fail')
    assert.equal(onSave(matchesReceipt)(receipt, call), 'pass')
  }
  assert.equal(saved(receipt, { ...receipt, events: [{ name: 'saved' }] }), 'inconclusive')
})

test('editing the same object after emission cannot repair an earlier wrong event', () => {
  const events = []
  const emit = observe(() => Effect.void, events)
  const note = { id: 7, text: 'water' }
  Effect.runSync(emit('saved', note))
  note.text = 'milk'
  assert.equal(saved(receipt, { ...receipt, reply: note, events }), 'fail')
  assert.equal(events[0].data.text, 'water')
})
