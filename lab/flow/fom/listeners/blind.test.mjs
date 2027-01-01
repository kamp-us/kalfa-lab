import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, close, eligible } from './listeners.mjs';

function immutable(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(immutable);
    Object.freeze(value);
  }
  return value;
}
const restart = value => immutable(JSON.parse(JSON.stringify(value)));
const base = immutable({ flow: 'room', author: 'Ana', source: 'chat:1', event: 'post',
  recipient: 'log:2', operation: 'append', map: { text: 'text' } });

function add(rows, spec, head) {
  const result = connect(restart(rows), restart(spec), head);
  const { id } = result.listener;
  assert.equal(typeof id, 'string');
  assert.ok(id.length > 0);
  assert.ok(!rows.some(row => row.id === id));
  const listener = { ...spec, id, since: head };
  assert.deepEqual(result, { kind: 'connected', listener, rows: [...rows, listener] });
  return restart(result);
}

test('repeated requests preserve the original author, mapping and boundary across restarts', () => {
  const other = add([], { ...base, flow: 'elsewhere' }, 0);
  let { rows, listener } = add(other.rows, base, 7);
  for (const [kind, author, text, head] of [
    ['present', 'Ben', 'text', 9], ['conflict', 'Cam', 'title', 11],
    ['conflict', 'Ana', 'title', 12], ['present', 'Ana', 'text', 15]
  ]) {
    const result = connect(rows, restart({ ...base, author, map: { text } }), head);
    assert.deepEqual(result, { kind, rows, listener });
    rows = restart(result.rows);
  }
});

test('each route component and flow distinguishes live subscriptions, including opaque strings', () => {
  let rows = [];
  for (const change of [{}, { flow: 'Room' }, { source: 'chat:2' }, { event: 'edit' },
    { recipient: 'log:1' }, { operation: 'replace' }, { source: 'chat', event: '1:post' },
    { flow: 'a|b', source: 'c' }, { flow: 'a', source: 'b|c' }]) {
    rows = add(rows, { ...base, ...change }, 2).rows;
  }
});

test('close removes only the selected flow and reopening starts a fresh lifetime', () => {
  const first = add([], base, 0);
  const left = add(first.rows, { ...base, flow: 'room:1' }, 1);
  const second = add(left.rows, { ...base, operation: 'send' }, 2);
  const right = add(second.rows, { ...base, flow: 'room:2' }, 3);
  assert.deepEqual(close(right.rows, 'missing'), right.rows);
  const kept = restart(close(right.rows, base.flow));
  assert.deepEqual(kept, [left.listener, right.listener]);
  assert.deepEqual(close(kept, base.flow), kept);
  const fresh = add(kept, base, 20);
  assert.ok(!right.rows.some(row => row.id === fresh.listener.id));
  assert.deepEqual(close(close(fresh.rows, 'room:1'), 'room:2'), [fresh.listener]);
  assert.deepEqual(close(restart([fresh.listener]), base.flow), []);
});

test('eligibility uses source and name beyond the exact head, preserving repeats and order', () => {
  const head = Number.MAX_SAFE_INTEGER - 6;
  const { listener } = add([], { ...base, map: { text: 'title' } }, head);
  const event = (offset, change = {}) => ({ source: base.source, name: base.event,
    position: head + offset, data: { text: 'same', title: 'subject' }, ...change });
  const events = restart([event(-2), event(0), event(1), event(2, { source: 'chat:2' }),
    event(3, { name: 'edit' }), event(4), event(6, { data: { text: 'last', title: 'Z' } })]);
  const expected = [events[2], events[5], events[6]];
  assert.deepEqual(eligible(listener, events), expected);
  assert.deepEqual(eligible(restart(listener), restart(events)), expected);
  assert.deepEqual(eligible(listener, immutable([])), []);
});
