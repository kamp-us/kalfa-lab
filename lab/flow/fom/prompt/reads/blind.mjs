import assert from 'node:assert/strict';

export async function check(run) {
  const steps = [
    'start', '@mine:save --text same', '@mine:save --text same',
    '@can:save --text other', '@mine:archive --id 7', 'scan',
    '@mine.active', '@mine#saved', '@can.active', '@can#saved',
    '@mine#archived', '@today#reported', 'restart', '@today#reported',
    '@mine#saved', '@mine.active', '@report#reported', '@today#scanned',
    'scan', '@mine:undoArchive --edit 41', '@mine.active', '@mine#saved',
    '@mine#restored', '@today#reported',
  ];
  const replies = await run(steps);
  assert.ok(Array.isArray(replies));
  assert.equal(replies.length, steps.length);
  let index = 0;
  function next() {
    const reply = replies[index++];
    assert.ok(reply && typeof reply === 'object' && !Array.isArray(reply), steps[index - 1]);
    return reply;
  }
  function nonempty(value) {
    assert.equal(typeof value, 'string');
    assert.ok(value.length > 0);
  }
  const occurrences = new Map();
  const ids = new Set();
  function history(actor, name, data) {
    const reply = next();
    assert.ok(Array.isArray(reply.events));
    assert.equal(reply.events.length, data.length);
    const events = data.map((payload, i) => {
      const id = reply.events[i]?.id;
      nonempty(id);
      const key = `${actor}#${name}:${i}`;
      if (occurrences.has(key)) {
        assert.equal(id, occurrences.get(key));
      } else {
        assert.ok(!ids.has(id), `duplicate occurrence ID at ${key}`);
        ids.add(id);
        occurrences.set(key, id);
      }
      return { id, data: payload };
    });
    assert.deepEqual(reply, { kind: 'history', actor, name, events });
  }
  function active(actor, value) {
    const reply = next();
    // Commit ordering is specified for history, not the active view.
    if (value.length === 2 && reply.value?.[0]?.id === value[1].id) {
      value = [...value].reverse();
    }
    assert.deepEqual(reply, { kind: 'output', actor, name: 'active', value });
  }
  function scan() {
    const reply = next();
    const change = reply.reports?.[0]?.change;
    nonempty(change);
    const report = { path: './exports/mix.wav', change, ids: [] };
    assert.deepEqual(reply, { kind: 'scan', reports: [report] });
    return report;
  }
  const mine = [{ id: 7, text: 'same' }, { id: 8, text: 'same' }];
  const other = { id: 7, text: 'other' };
  assert.deepEqual(next(), { kind: 'started', alias: 'today', book: 'mine' });
  for (const note of mine) assert.deepEqual(next(), { kind: 'saved', book: 'mine', ...note });
  assert.deepEqual(next(), { kind: 'saved', book: 'can', ...other });
  assert.deepEqual(next(), { kind: 'success', value: { edit: 41 } });
  const first = scan();
  active('mine', [mine[1]]);
  history('mine', 'saved', mine);
  active('can', [other]);
  history('can', 'saved', [other]);
  history('mine', 'archived', [{ id: 7 }]);
  history('today', 'reported', [first]);
  assert.equal(replies[index++], null);
  history('today', 'reported', [first]);
  history('mine', 'saved', mine);
  active('mine', [mine[1]]);
  for (let i = 0; i < 2; i++) {
    const refusal = next();
    assert.equal(refusal.kind, 'error');
    nonempty(refusal.message);
  }
  const second = scan();
  assert.notEqual(second.change, first.change);
  assert.deepEqual(next(), { kind: 'success', value: mine[0] });
  active('mine', mine);
  history('mine', 'saved', mine);
  history('mine', 'restored', [mine[0]]);
  history('today', 'reported', [first, second]);
  assert.equal(index, steps.length);
}
