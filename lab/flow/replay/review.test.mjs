import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  announcedOnce,
  matchesReceipt,
  matchesRequest,
  onSave,
  saved,
} from './Save.laws.ts';

function saveExample() {
  const receipt = {
    id: '007',
    operation: 'save',
    input: { text: 'milk' },
    reply: { id: 7, text: 'milk' },
  };
  const call = {
    id: '007',
    operation: 'save',
    input: { text: 'milk' },
    reply: { text: 'milk', id: 7 },
    events: [{ name: 'saved', data: { id: 7, text: 'milk' } }],
  };
  return { receipt, call };
}

test('saved accepts equal JSON objects with different key order', () => {
  const { receipt, call } = saveExample();
  assert.equal(saved(receipt, call), 'pass');
});

test('matchesRequest rejects an extra recorded input field even when text matches', () => {
  const { receipt, call } = saveExample();
  call.input.draft = false;
  assert.equal(onSave(matchesRequest)(receipt, call), 'fail');
  assert.equal(saved(receipt, call), 'fail');
  assert.equal(onSave(matchesReceipt, announcedOnce)(receipt, call), 'pass');
});

test('matchesReceipt rejects an extra reply field even when the event agrees with it', () => {
  const { receipt, call } = saveExample();
  call.reply.meta = { tags: ['food'], pinned: false };
  call.events[0].data.meta = { pinned: false, tags: ['food'] };
  assert.equal(onSave(matchesReceipt)(receipt, call), 'fail');
  assert.equal(saved(receipt, call), 'fail');
  assert.equal(onSave(announcedOnce)(receipt, call), 'pass');
});

test('announcedOnce rejects an extra saved data field even when id and text match', () => {
  const { receipt, call } = saveExample();
  call.events[0].data.meta = null;
  assert.equal(onSave(announcedOnce)(receipt, call), 'fail');
  assert.equal(saved(receipt, call), 'fail');
  assert.equal(onSave(matchesRequest, matchesReceipt)(receipt, call), 'pass');
});

test('announcedOnce detects a field present only on the recorded reply', () => {
  const { receipt, call } = saveExample();
  call.reply.version = 2;
  assert.equal(onSave(announcedOnce)(receipt, call), 'fail');
});

test('announcedOnce compares nested values, not just the set of fields', () => {
  const { receipt, call } = saveExample();
  call.reply.meta = { tags: ['food'] };
  call.events[0].data.meta = { tags: ['drink'] };
  assert.equal(onSave(announcedOnce)(receipt, call), 'fail');
});

test('recorded JSON null is contradictory input, not a missing observation', () => {
  const { receipt, call } = saveExample();
  call.input = null;
  assert.equal(onSave(matchesRequest)(receipt, call), 'fail');
});

test('matchesReceipt rejects a recorded JSON null instead of a Note', () => {
  const { receipt, call } = saveExample();
  call.reply = null;
  assert.equal(onSave(matchesReceipt)(receipt, call), 'fail');
});

test('announcedOnce rejects JSON null data instead of the recorded reply', () => {
  const { receipt, call } = saveExample();
  call.events[0].data = null;
  assert.equal(onSave(announcedOnce)(receipt, call), 'fail');
});

test('a missing call is inconclusive', () => {
  const { receipt } = saveExample();
  assert.equal(saved(receipt, undefined), 'inconclusive');
});

test('extra fields on a different request do not contradict this Save', () => {
  const { receipt, call } = saveExample();
  call.id = '008';
  call.input.draft = true;
  assert.equal(saved(receipt, call), 'inconclusive');
  assert.equal(onSave(matchesRequest)(receipt, call), 'inconclusive');
});

test('matchesRequest checks the requested text and operation independently of the reply', () => {
  const { receipt, call } = saveExample();
  const check = onSave(matchesRequest);
  receipt.input.text = 'bread';
  assert.equal(check(receipt, call), 'fail');
  call.input.text = 'bread';
  assert.equal(check(receipt, call), 'pass');
  call.operation = 'load';
  assert.equal(check(receipt, call), 'fail');
});

test('matchesReceipt notices changes to either caller Note field despite matching recorded evidence', () => {
  const { receipt, call } = saveExample();
  for (const reply of [{ id: 8, text: 'milk' }, { id: 7, text: 'bread' }]) {
    const changed = { ...receipt, reply };
    assert.equal(onSave(matchesReceipt)(changed, call), 'fail');
    assert.equal(onSave(matchesRequest, announcedOnce)(changed, call), 'pass');
    assert.equal(saved(changed, call), 'fail');
  }
});

test('announcedOnce requires exactly one saved event, not just one matching payload', () => {
  const { receipt, call } = saveExample();
  call.events.push({ name: 'saved', data: { id: 7, text: 'bread' } });
  assert.equal(onSave(announcedOnce)(receipt, call), 'fail');
  assert.equal(saved(receipt, call), 'fail');
  assert.equal(onSave(matchesRequest, matchesReceipt)(receipt, call), 'pass');
});
