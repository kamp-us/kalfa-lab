import test from 'node:test';
import assert from 'node:assert/strict';
import { agreesWith } from './outcome.laws.ts';
const refusal = () => ({ notebook: 'N', id: '007', operation: 'save', input: { text: ' ' }, outcome: { kind: 'refusal', reply: { _tag: 'InvalidNote' } } });
const found = (calls, notebook = 'N') => ({ kind: 'found', notebook, calls });
const call = (id, operation, input, outcome) => ({ id, operation, input, outcome });
const waiting = (id, operation, input) => call(id, operation, input, { kind: 'unanswered' });
const success = (reply) => ({ kind: 'success', reply, events: [] });
const refused = (reply) => ({ kind: 'refusal', reply });

test('review example and matching waiting are inconclusive', { timeout: 20000 }, () => {
  const r = refusal();
  assert.equal(agreesWith(r, found([waiting('007', 'save', { text: ' ' })])), 'inconclusive');
  assert.equal(agreesWith({ ...r, id: '010', outcome: { kind: 'success', reply: { saved: true } } }, found([waiting('010', 'save', { text: ' ' })])), 'inconclusive');
});

test('absent or malformed receipt is inconclusive', { timeout: 20000 }, () => {
  const report = found([call('007', 'save', { text: ' ' }, refused({ _tag: 'InvalidNote' }))]);
  const bad = [undefined, null, {}, { ...refusal(), outcome: { kind: 'maybe', reply: null } }, { ...refusal(), outcome: { kind: 'refusal' } }, { ...refusal(), id: '' }];
  for (const receipt of bad) assert.equal(agreesWith(receipt, report), 'inconclusive');
});

test('unknown report, wrong notebook, absent id are inconclusive', { timeout: 20000 }, () => {
  const r = refusal();
  const conclusive = call('007', 'save', { text: ' ' }, refused({ _tag: 'InvalidNote' }));
  assert.equal(agreesWith(r, { kind: 'unknown' }), 'inconclusive');
  assert.equal(agreesWith(r, found([conclusive], 'other')), 'inconclusive');
  assert.equal(agreesWith(r, found([{ ...conclusive, id: '008' }])), 'inconclusive');
  assert.equal(agreesWith(r, found([])), 'inconclusive');
});

test('wrong operation or deeply different input fails while waiting', { timeout: 20000 }, () => {
  const input = { text: ' ', meta: { tags: ['a', { n: 1 }] } };
  const r = { ...refusal(), input };
  assert.equal(agreesWith(r, found([waiting('007', 'delete', input)])), 'fail');
  const changed = { text: ' ', meta: { tags: ['a', { n: 2 }] } };
  assert.equal(agreesWith(r, found([waiting('007', 'save', changed)])), 'fail');
});

test('kind and whole reply must match, and neighbors do not mask', { timeout: 20000 }, () => {
  const input = { text: 'ok', tags: ['x', { n: 2 }] };
  const reply = { saved: true, rows: [1, 2], meta: { note: 'whole' } };
  const r = { notebook: 'N', id: '010', operation: 'save', input, outcome: { kind: 'success', reply } };
  const wait = waiting('other', 'save', { text: 'later' });
  const refusalNeighbor = call('refused', 'save', { text: 'no' }, refused({ _tag: 'Other' }));
  assert.equal(agreesWith(r, found([wait, call('010', 'save', input, success(structuredClone(reply))), refusalNeighbor])), 'pass');
  assert.equal(agreesWith(r, found([wait, call('010', 'save', input, success({ ...reply, rows: [1, 3] })), refusalNeighbor])), 'fail');
  assert.equal(agreesWith(r, found([wait, call('010', 'save', input, success({ saved: true, rows: [1, 2] })), refusalNeighbor])), 'fail');
  assert.equal(agreesWith(r, found([wait, call('010', 'save', input, refused(structuredClone(reply))), refusalNeighbor])), 'fail');
  assert.equal(agreesWith(r, found([wait, waiting('010', 'save', input), refusalNeighbor])), 'inconclusive');
  const rr = refusal();
  assert.equal(agreesWith(rr, found([wait, call('007', 'save', { text: ' ' }, refused({ _tag: 'InvalidNote' })), refusalNeighbor])), 'pass');
  assert.equal(agreesWith(rr, found([wait, call('007', 'save', { text: ' ' }, refused({ _tag: 'Other' })), refusalNeighbor])), 'fail');
});

test('novel nested case is judged without mutating inputs', { timeout: 20000 }, () => {
  const input = { note: { text: '\n\t ', lines: ['x', { y: null }] } };
  const reply = { revision: 3, tags: ['a', 'b'] };
  const r = { notebook: 'lab-2', id: 'case-42', operation: 'append', input, outcome: { kind: 'success', reply } };
  const report = found([waiting('neighbor', 'append', { note: { text: 'later' } }), call('case-42', 'append', structuredClone(input), success(structuredClone(reply))), call('refused', 'append', { note: { text: 'nope' } }, refused({ _tag: 'InvalidNote' }))], 'lab-2');
  const beforeR = structuredClone(r); const beforeReport = structuredClone(report);
  assert.equal(agreesWith(r, report), 'pass');
  assert.deepEqual(r, beforeR);
  assert.deepEqual(report, beforeReport);
});
