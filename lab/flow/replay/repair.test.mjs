import assert from 'node:assert/strict'
import test from 'node:test'
import { announcedOnce, matchesReceipt, matchesRequest, onSave, saved } from './Save.laws.ts'

const receipt = { id: '007', operation: 'save', input: { text: 'milk' }, reply: { id: 7, text: 'milk' } }
const events = data => [{ name: 'saved', data }]
const correct = { ...receipt, events: events(receipt.reply) }
const extraInput = { ...receipt.input, extra: null }
const extraNote = { ...receipt.reply, extra: false }

test('an extra recorded input field contradicts only the request', () => {
  const call = { ...correct, input: extraInput }
  assert.equal(onSave(matchesRequest)(receipt, call), 'fail')
  assert.equal(onSave(matchesReceipt, announcedOnce)(receipt, call), 'pass')
  assert.equal(saved(receipt, call), 'fail')
})

test('an extra reply field contradicts the receipt even when the event agrees', () => {
  const call = { ...correct, reply: extraNote, events: events({ ...extraNote }) }
  assert.equal(onSave(matchesReceipt)(receipt, call), 'fail')
  assert.equal(onSave(matchesRequest, announcedOnce)(receipt, call), 'pass')
  assert.equal(saved(receipt, call), 'fail')
})

test('an extra saved event field contradicts the recorded reply', () => {
  const call = { ...correct, events: events(extraNote) }
  assert.equal(onSave(announcedOnce)(receipt, call), 'fail')
  assert.equal(onSave(matchesRequest, matchesReceipt)(receipt, call), 'pass')
  assert.equal(saved(receipt, call), 'fail')
})

test('a saved event missing an extra reply field also contradicts the reply', () => {
  const call = { ...correct, reply: extraNote }
  assert.equal(onSave(announcedOnce)(receipt, call), 'fail')
  assert.equal(saved(receipt, call), 'fail')
})

test('matching fields in a different order pass, including nested input fields', () => {
  const request = { ...receipt, input: { text: 'milk', extra: { a: 1, b: null } } }
  const call = { ...correct, input: { extra: { b: null, a: 1 }, text: 'milk' }, reply: { text: 'milk', id: 7 } }
  assert.equal(saved(request, call), 'pass')
  call.input.extra.a = 2
  assert.equal(onSave(matchesRequest)(request, call), 'fail')
})

test('extra input fields cannot establish a violation without complete matching evidence', () => {
  const call = { ...correct, input: extraInput }
  assert.equal(saved(receipt, { ...call, id: '7' }), 'inconclusive')
  assert.equal(onSave(matchesRequest)(receipt, { ...call, events: [{ name: 'saved' }] }), 'inconclusive')
})
