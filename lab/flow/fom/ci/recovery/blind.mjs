import assert from 'node:assert/strict';

// Each checkpoint specifies the cumulative number of CI and Node lookups.
const histories = {
  lost:  [['cut', 0, 0], ['done', 1, 1], ['done', 1, 1]],
  away:  [['cut', 0, 0], ['pending', 1, 0], ['done', 2, 1], ['done', 2, 1]],
  again: [['cut', 0, 0], ['cut', 1, 1], ['done', 2, 2], ['done', 2, 2]],
};

function opaque(value) {
  assert.equal(typeof value, 'string');
  assert.ok(value.length > 0);
  return value;
}

function send({ id, notebook }, input) {
  return { method: 'send', id: opaque(id), notebook: opaque(notebook), input };
}

function lookups(request, count) {
  return Array.from({ length: count }, () => ({ ...request, method: 'lookup' }));
}

export async function check(run) {
  for (const key of ['A', 'B']) {
    for (const [mode, history] of Object.entries(histories)) {
      const rows = await run([{ key, mode }]);
      const { sha, frames } = rows[0];
      assert.match(sha, /^[0-9a-f]{40}$/);
      const commit = { commit: sha };
      const first = frames[0];
      const ci = send(first.outer[0], commit);
      const [git, node] = first.inner;
      const checkout = { ...send(git, commit), operation: 'checkout' };
      const directory = opaque(node.input.directory);
      const test = { ...send(node, { ...commit, directory }), operation: 'test' };
      assert.equal(new Set([ci.id, checkout.id, test.id]).size, 3);
      assert.notEqual(checkout.notebook, test.notebook);

      const verdict = key === 'A'
        ? { ...commit, verdict: 'passed', evidence: 'check A passed' }
        : { ...commit, verdict: 'failed', evidence: 'check B failed: expected 375 cents, got 128' };
      const pending = { ...commit, verdict: 'pending', evidence: null };
      const expected = history.map(([stop, ciCount, nodeCount]) => ({
        stop,
        outer: [ci, ...lookups(ci, ciCount)],
        inner: [checkout, test, ...lookups(test, nodeCount)],
        starts: 1,
        exits: [key === 'A' ? 0 : 1],
        handlers: ['checkout', 'test'],
        answers: stop === 'done' ? [verdict] : [],
        reports: stop === 'done' ? [verdict] : [],
        current: stop === 'done' ? verdict : pending,
      }));
      assert.deepEqual(rows, [{ sha, frames: expected }], `${key}/${mode}`);
    }
  }
}
