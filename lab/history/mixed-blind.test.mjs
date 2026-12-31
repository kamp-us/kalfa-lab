import test from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from './history.ts';

const NB = 'notebook-1';
const U = { kind: 'unknown' };
const C = (id, operation, input) => ({ id, operation, input });
const F = (rows, notebook = NB) => ({ notebook, rows });
const freeze = (x) => (x && typeof x === 'object' ? (Object.freeze(x), Object.values(x).forEach(freeze), x) : x);
const without = (r, k) => Object.fromEntries(Object.entries(r).filter(([n]) => n !== k));
const G = (d = 1, s = 'g', i = s, k = 'answer', m = `${s}m`, a = `${s}a`) => {
  const call = C(i, 'op', { ok: true });
  const response = k === 'answer'
    ? { kind: 'answer', message: a, delivery: d, call, reply: null, events: [] }
    : { kind: 'refusal', message: a, delivery: d, call, reply: null };
  return [{ kind: 'call', message: m, call }, { kind: 'issued', source: m, delivery: d, call }, response, { kind: 'applied', source: a }];
};
const rejects = (name, cases) => test(name, () => {
  for (const [label, facts] of cases) assert.deepStrictEqual(outcomes(NB, facts), U, label);
});

test('mixed example: replies, refusals, unanswered, ordering, metadata', () => {
  const c007 = C('007', 'note.save', { text: 'remember this', tags: ['a', 'b'] }), cBlank = C('008', 'note.save', '');
  const c7 = C('7', 'note.save', { text: 'remember this', tags: ['a', 'b'] }), c4 = C('004', 'note.read', null);
  const r007 = { kind: 'refusal', saved: true, note: null }, rBlank = { kind: 'success', ok: true };
  const events = [{ name: 'saved', data: { text: 'remember this', meta: null }, at: 1 }, { name: 'echo', data: [1, 2] }, { name: 'nil', data: null }];
  const rows = [
    { kind: 'answer', message: 'a007', delivery: 42, call: c007, reply: r007, events, extra: 1 }, { kind: 'call', message: 'm007', call: c007, extra: 1 },
    { kind: 'applied', source: 'a007' }, { kind: 'issued', source: 'm007', delivery: 42, call: c007 },
    { kind: 'call', message: 'mBlank', call: cBlank }, { kind: 'issued', source: 'mBlank', delivery: 44, call: cBlank, extra: 1 },
    { kind: 'refusal', message: 'aBlank', delivery: 44, call: cBlank, reply: rBlank }, { kind: 'applied', source: 'aBlank' },
    { kind: 'call', message: 'm7', call: c7 }, { kind: 'applied', source: 'a7' },
    { kind: 'issued', source: 'm7', delivery: Number.MAX_SAFE_INTEGER, call: c7 }, { kind: 'answer', message: 'a7', delivery: Number.MAX_SAFE_INTEGER, call: c7, reply: null, events: [] },
    { kind: 'issued', source: 'm4', delivery: 999, call: c4 }, { kind: 'call', message: 'm4', call: c4 },
  ];
  const expected = { kind: 'found', notebook: NB, calls: [
    { ...c007, outcome: { kind: 'success', reply: r007, events: [{ name: 'saved', data: { text: 'remember this', meta: null } }, { name: 'echo', data: [1, 2] }, { name: 'nil', data: null }] } }, { ...cBlank, outcome: { kind: 'refusal', reply: rBlank } },
    { ...c7, outcome: { kind: 'success', reply: null, events: [] } }, { ...c4, outcome: { kind: 'unanswered' } },
  ] };
  const facts = freeze({ ...F(rows), extra: true });
  const snapshot = structuredClone(facts);
  assert.deepStrictEqual(outcomes(NB, facts), expected);
  assert.deepStrictEqual(facts, snapshot);
  const reordered = [...rows.filter((r) => r.kind !== 'call').reverse(), ...rows.filter((r) => r.kind === 'call')];
  assert.deepStrictEqual(outcomes(NB, F(reordered)), expected);
});

test('empty read yields found with no calls', () => {
  assert.deepStrictEqual(outcomes(NB, F([])), { kind: 'found', notebook: NB, calls: [] });
});

test('call rows determine report order', () => {
  const a = G(1, 'a'), b = G(5, 'b');
  const rows = [b[1], a[2], b[0], a[0], b[3], a[1], b[2], a[3]];
  const outcome = { kind: 'success', reply: null, events: [] };
  const want = [b[0].call, a[0].call].map((call) => ({ ...call, outcome }));
  assert.deepStrictEqual(outcomes(NB, F(rows)), { kind: 'found', notebook: NB, calls: want });
});

rejects('invalid reads, joins, conflicts, duplicate identities, and fields', [
  ['missing issuance', F([...G(1, 'ok'), { kind: 'call', message: 'lost', call: C('lost', 'op', null) }])],
  ['orphan issued', F([...G(1, 'ok'), { kind: 'issued', source: 'ghost', delivery: 20, call: C('ghost', 'op', null) }])],
  ['unapplied answer', F([...G(1, 'ok'), ...G(3, 'bad').slice(0, 3)])],
  ['unapplied refusal', F([...G(1, 'ok'), ...G(3, 'bad', 'bad', 'refusal').slice(0, 3)])],
  ['orphan applied', F([...G(1, 'ok'), { kind: 'applied', source: 'ghost' }])],
  ['applied linked to call message', F([...G(1, 'ok'), { kind: 'applied', source: 'okm' }])],
  ['duplicate issued link', F([...G(1, 'ok'), { kind: 'issued', source: 'okm', delivery: 20, call: G(1, 'ok')[0].call }])],
  ['duplicate applied link', F([...G(1, 'ok'), { kind: 'applied', source: 'oka' }])],
  ['duplicate answer row', F([...G(1, 'ok'), G(1, 'ok')[2]])],
  ['duplicate request id', F([...G(1, 'ok'), ...G(3, 'bad', 'ok')])],
  ['duplicate call message', F([...G(1, 'ok'), ...G(3, 'bad', 'bad', 'answer', 'okm')])],
  ['message shared by call and answer', F([...G(1, 'ok'), ...G(3, 'bad', 'bad', 'answer', 'badm', 'okm')])],
  ['duplicate delivery', F([...G(1, 'ok'), ...G(1, 'bad')])],
  ['answer and refusal for one call', F([...G(1, 'ok'), { kind: 'refusal', message: 'extra', delivery: 20, call: G(1, 'ok')[0].call, reply: null }, { kind: 'applied', source: 'extra' }])],
  ['issued input conflicts', F(G(1, 'ok').map((r) => r.kind === 'issued' ? { ...r, call: C('ok', 'op', { ok: false }) } : r))],
  ['answer operation conflicts', F(G(1, 'ok').map((r) => r.kind === 'answer' ? { ...r, call: C('ok', 'changed', { ok: true }) } : r))],
  ['issued source conflicts with echoed call', F(G(1, 'ok').map((r) => r.kind === 'issued' ? { ...r, call: C('other', 'op', { ok: true }) } : r))],
  ['array order conflicts', F(G(1, 'ok').map((r) => r.call ? { ...r, call: C('ok', 'op', { arr: r.kind === 'issued' ? [2, 1] : [1, 2] }) } : r))],
  ['wrong notebook', F(G(1, 'ok'), 'other')], ['null facts', null],
  ['array facts', []], ['missing rows', { notebook: NB }], ['rows not array', { notebook: NB, rows: 'x' }],
  ['null row', F([...G(1, 'ok'), null])], ['unknown row kind', F([...G(1, 'ok'), { kind: 'note', message: 'x' }])],
  ['call row missing message', F([...G(1, 'ok'), { kind: 'call', call: C('lost', 'op', null) }])],
  ['empty call message', F(G().map((r) => r.kind === 'call' ? { ...r, message: '' } : r.kind === 'issued' ? { ...r, source: '' } : r))],
  ['empty call id', F(G(1, 'g', ''))], ['empty operation', F(G().map((r) => r.call ? { ...r, call: { ...r.call, operation: '' } } : r))],
  ['empty issued source', F(G().map((r) => r.kind === 'issued' ? { ...r, source: '' } : r))],
  ['empty answer message', F(G().map((r) => r.kind === 'answer' ? { ...r, message: '' } : r.kind === 'applied' ? { ...r, source: '' } : r))],
  ['empty applied source', F(G().map((r) => r.kind === 'applied' ? { ...r, source: '' } : r))],
  ['empty event name', F(G().map((r) => r.kind === 'answer' ? { ...r, events: [{ name: '', data: null }] } : r))],
  ['non-string call id', F(G(1, 'g', 7))],
  ['answer missing events', F(G().map((r) => r.kind === 'answer' ? without(r, 'events') : r))],
  ['events not array', F(G().map((r) => r.kind === 'answer' ? { ...r, events: {} } : r))],
  ['event missing data', F(G().map((r) => r.kind === 'answer' ? { ...r, events: [{ name: 'e' }] } : r))],
  ['refusal missing reply', F(G(1, 'g', 'g', 'refusal').map((r) => r.kind === 'refusal' ? without(r, 'reply') : r))],
  ['call missing input', F(G().map((r) => r.call ? { ...r, call: { id: 'g', operation: 'op' } } : r))],
  ['zero delivery', F(G(0))], ['fractional delivery', F(G(1.5))],
  ['unsafe delivery', F(G(Number.MAX_SAFE_INTEGER + 1))], ['string delivery', F(G('1'))],
]);

test('JSON call comparison ignores object key order', () => {
  const rows = G(1, 'ok').map((r) => r.call ? { ...r, call: C('ok', 'op', r.kind === 'issued' ? { z: { b: 2, a: 1 }, a: [1, 2] } : { a: [1, 2], z: { a: 1, b: 2 } }) } : r);
  const call = { id: 'ok', operation: 'op', input: { a: [1, 2], z: { a: 1, b: 2 } } };
  assert.deepStrictEqual(outcomes(NB, F(rows)), { kind: 'found', notebook: NB, calls: [{ ...call, outcome: { kind: 'success', reply: null, events: [] } }] });
});
