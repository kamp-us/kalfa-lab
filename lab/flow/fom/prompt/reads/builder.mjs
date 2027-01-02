import assert from 'node:assert/strict';

export async function check(run) {
  const first = { id: 7, text: 'same' };
  const second = { id: 8, text: 'same' };
  const other = { id: 7, text: 'other' };
  const reports = [];
  const occurrences = new Map();
  const ids = new Set();
  const changes = new Set();
  const nonempty = value => typeof value === 'string' && value.length > 0;
  const exact = expected => reply => assert.deepStrictEqual(reply, expected);
  const output = (actor, name, value) => exact({ kind: 'output', actor, name, value });

  function history(actor, name, data) {
    return reply => {
      assert.ok(Array.isArray(reply?.events));
      assert.equal(reply.events.length, data.length);
      const events = data.map((payload, index) => {
        const id = reply.events[index]?.id;
        assert.ok(nonempty(id));
        const key = `${actor}#${name}:${index}`;
        if (occurrences.has(key)) {
          assert.equal(id, occurrences.get(key), `unstable event ID for ${key}`);
        } else {
          assert.ok(!ids.has(id), `reused event ID for ${key}`);
          occurrences.set(key, id);
          ids.add(id);
        }
        return { id, data: payload };
      });
      assert.deepStrictEqual(reply, { kind: 'history', actor, name, events });
    };
  }

  function scan(reply) {
    const change = reply?.reports?.[0]?.change;
    assert.ok(nonempty(change) && !changes.has(change));
    changes.add(change);
    const report = { path: './exports/mix.wav', change, ids: [] };
    assert.deepStrictEqual(reply, { kind: 'scan', reports: [report] });
    reports.push(report);
  }

  function blocked(reply) {
    assert.equal(reply?.kind, 'error');
    assert.ok(nonempty(reply.message));
  }

  const save = note => ['@mine:save --text same', exact({ kind: 'saved', book: 'mine', ...note })];
  const saved = ['@mine#saved', history('mine', 'saved', [first, second])];
  const archived = ['@mine#archived', history('mine', 'archived', [{ id: 7 }])];
  const reported = ['@today#reported', history('today', 'reported', reports)];
  const checks = [
    ['start', exact({ kind: 'started', alias: 'today', book: 'mine' })],
    save(first),
    save(second),
    ['@can:save --text other', exact({ kind: 'saved', book: 'can', ...other })],
    ['@mine:archive --id 7', exact({ kind: 'success', value: { edit: 41 } })],
    ['@mine.active', output('mine', 'active', [second])],
    saved,
    archived,
    ['@can.active', output('can', 'active', [other])],
    ['@can#saved', history('can', 'saved', [other])],
    ['@mine.theme', output('mine', 'theme', 'dark')],
    ['scan', scan],
    reported,
    ['@report#reported', blocked],
    ['@today#scanned', blocked],
    ['restart', exact(null)],
    reported,
    ['scan', scan],
    reported,
    ['@mine:undoArchive --edit 41', exact({ kind: 'success', value: first })],
    ['@mine.active', output('mine', 'active', [first, second])],
    saved,
    archived,
    ['@mine#restored', history('mine', 'restored', [first])],
  ];
  const replies = await run(checks.map(([step]) => step));
  assert.ok(Array.isArray(replies));
  assert.equal(replies.length, checks.length);
  checks.forEach(([, verify], index) => verify(replies[index]));
}
