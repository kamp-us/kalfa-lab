import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, close, eligible } from './listeners.mjs';

const spec = { flow: 'room', author: 'Ada', source: 'in:1', event: 'post',
  recipient: 'out:1', operation: 'send', map: { text: 'text' } };
const restart = value => JSON.parse(JSON.stringify(value));

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function add(rows, input, head) {
  const result = connect(freeze(rows), freeze(input), head);
  const { id } = result.listener;
  assert.equal(typeof id, 'string');
  assert.ok(id.length > 0 && !rows.some(row => row.id === id));
  const listener = { ...input, id, since: head };
  assert.deepEqual(result, { rows: [...rows, listener], kind: 'connected', listener });
  return result.rows;
}

test('shared route keeps first author and start on retry or conflict across restart', () => {
  const rows = add([], spec, 7);
  for (const [author, text, kind] of [
    ['Ada', 'text', 'present'], ['Bo', 'text', 'present'],
    ['Bo', 'title', 'conflict'], ['Ada', 'title', 'conflict'],
  ]) {
    const input = { ...spec, author, map: { text } };
    const result = connect(freeze(restart(rows)), freeze(input), 29);
    assert.deepEqual(result, { rows, kind, listener: rows[0] });
  }
});

test('every route field and flow independently distinguish subscriptions', () => {
  let rows = add([], spec, 0);
  for (const key of ['flow', 'source', 'event', 'recipient', 'operation']) {
    rows = add(rows, { ...spec, [key]: `${spec[key]}:2` }, rows.length);
  }
  const last = rows.at(-1);
  const result = connect(freeze(restart(rows)), { ...spec, operation: last.operation }, 12);
  assert.deepEqual(result, { rows, kind: 'present', listener: last });
});

test('closing removes only that flow and reconnect starts a new lifetime', () => {
  let rows = add([], spec, 3);
  rows = add(rows, { ...spec, flow: 'neighbor' }, 4);
  rows = add(rows, { ...spec, event: 'edit' }, 5);
  rows = add(rows, { ...spec, flow: 'other' }, 6);
  const survivors = close(freeze(restart(rows)), spec.flow);
  assert.deepEqual(survivors, [rows[1], rows[3]]);
  assert.deepEqual(close(freeze(survivors), spec.flow), survivors);
  const fresh = add(restart(survivors), restart(spec), 17).at(-1);
  assert.ok(rows.every(row => row.id !== fresh.id));
  const empty = close(freeze([fresh]), spec.flow);
  assert.deepEqual(empty, []);
  const [again] = add(empty, spec, 17);
  assert.notEqual(again.id, fresh.id);
  assert.ok(rows.every(row => row.id !== again.id));
});

test('eligibility respects source, name and exclusive position without deduplicating', () => {
  const [listener] = add([], { ...spec, map: { text: 'title' } }, 8);
  const event = (position, source = spec.source, name = spec.event) =>
    ({ source, name, position, data: { text: 'hello', title: 'subject' } });
  const events = [event(1), event(8), event(9), event(10, 'in:2'),
    event(11, spec.source, 'edit'), event(12), event(Number.MAX_SAFE_INTEGER)];
  for (const current of [listener, listener, restart(listener)]) {
    assert.deepEqual(eligible(freeze(current), freeze(events)),
      [events[2], events[5], events[6]]);
  }
  assert.deepEqual(eligible(listener, []), []);
});
