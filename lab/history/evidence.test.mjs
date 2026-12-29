import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect } from 'effect'
import { observe } from './live.ts'
import { matchesReceipt, announcedOnce, onSave, saved } from './Save.laws.ts'

const receipt = { id: '007', operation: 'save', input: { text: 'milk' }, reply: { id: 7, text: 'milk' } }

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
