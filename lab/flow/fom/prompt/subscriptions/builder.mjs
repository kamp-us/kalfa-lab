import assert from 'node:assert/strict';

export async function check(run) {
  const mine = 'on @mine#saved -> @inbox:notify';
  const can = 'on @can#saved -> @inbox:notify';
  const steps = [
    { client: 'b', text: '@mine:save --text before' },
    { client: 'a', text: '@can:save --text earlier' },
    { client: 'a', text: mine },
    { client: 'b', text: mine },
    { client: 'b', text: '@mine:save --text echo' },
    { client: 'a', text: '@mine:archive --id 8' },
    { client: 'b', text: can },
    { client: 'a', text: 'on @mine#missing -> @inbox:notify' },
    { op: 'restart' },
    { client: 'a', text: '@can:save --text echo' },
    { client: 'a', text: can },
    { client: 'b', text: mine },
    { client: 'a', text: '@mine:save --text echo' },
    { op: 'restart' },
    { client: 'a', text: mine },
    { client: 'b', text: can },
    { client: 'b', text: '@mine:save --text last' },
  ];
  const rows = await run(steps);
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, steps.length);

  const connections = new Map();
  const requests = new Set();
  const occurrences = new Set();
  const sends = [];
  const inbox = [];
  let notebook;
  function opaque(value) {
    assert.equal(typeof value, 'string');
    assert.ok(value.length > 0);
    return value;
  }
  function fresh(set, value) {
    opaque(value);
    assert.ok(!set.has(value));
    set.add(value);
    return value;
  }
  function expect(i, reply) {
    assert.deepEqual(rows[i], { reply, sends, inbox }, `step ${i + 1}`);
  }
  function connect(i, line) {
    if (connections.has(line)) {
      expect(i, { kind: 'present', id: connections.get(line), author: 'local user' });
    } else {
      const id = opaque(rows[i]?.reply?.id);
      assert.ok(![...connections.values()].includes(id));
      connections.set(line, id);
      expect(i, { kind: 'connected', id });
    }
  }
  function save(i, book, id, text, delivered = false) {
    if (delivered) {
      const send = rows[i]?.sends?.[sends.length];
      const event = rows[i]?.inbox?.[inbox.length];
      notebook ??= opaque(send?.notebook);
      sends.push({ notebook, request: fresh(requests, send?.request), input: { id, text } });
      inbox.push({ id: fresh(occurrences, event?.id), data: { id, text } });
    }
    expect(i, { kind: 'saved', book, id, text });
  }

  save(0, 'mine', 7, 'before');
  save(1, 'can', 7, 'earlier');
  connect(2, mine);
  connect(3, mine);
  save(4, 'mine', 8, 'echo', true);
  expect(5, { kind: 'success', value: { edit: 41 } });
  connect(6, can);
  const error = rows[7]?.reply;
  assert.ok(error && typeof error === 'object' && !Array.isArray(error));
  assert.equal(error.kind, 'error');
  opaque(error.message);
  expect(7, error);
  expect(8, null);
  save(9, 'can', 8, 'echo', true);
  connect(10, can);
  connect(11, mine);
  save(12, 'mine', 9, 'echo', true);
  expect(13, null);
  connect(14, mine);
  connect(15, can);
  save(16, 'mine', 10, 'last', true);
}
