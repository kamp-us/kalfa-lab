import assert from 'node:assert/strict';

const stops = {
  lost: ['cut', 'done', 'done'],
  away: ['cut', 'pending', 'done', 'done'],
  again: ['cut', 'cut', 'done', 'done'],
};

function opaque(value) {
  assert.equal(typeof value, 'string');
  assert.ok(value.length > 0);
  return value;
}

function checkHistory(key, mode, row) {
  const { sha, frames } = row;
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.ok(Array.isArray(frames));
  assert.equal(frames.length, stops[mode].length);

  // Only opaque values come from the recording. Rebuild the calls by value.
  const [ci] = frames[0].outer;
  const [git, node] = frames[0].inner;
  const send = ({ id, notebook }) => ({
    method: 'send', id: opaque(id), notebook: opaque(notebook), input: { commit: sha },
  });
  const runCall = send(ci);
  const checkout = { ...send(git), operation: 'checkout' };
  const test = { ...send(node), operation: 'test' };
  test.input.directory = opaque(node.input.directory);
  assert.equal(new Set([runCall.id, checkout.id, test.id]).size, 3);
  assert.notEqual(checkout.notebook, test.notebook);

  const passed = key === 'A';
  const verdict = {
    commit: sha,
    verdict: passed ? 'passed' : 'failed',
    evidence: passed ? 'check A passed' : 'check B failed: expected 375 cents, got 128',
  };
  const pending = { commit: sha, verdict: 'pending', evidence: null };
  const outer = [runCall];
  const inner = [checkout, test];
  const expected = stops[mode].map((stop, index, history) => {
    if (index > 0 && history[index - 1] !== 'done') {
      outer.push({ ...runCall, method: 'lookup' });
      if (stop !== 'pending') inner.push({ ...test, method: 'lookup' });
    }
    const done = stop === 'done';
    return {
      stop, outer: [...outer], inner: [...inner],
      starts: 1, exits: [passed ? 0 : 1], handlers: ['checkout', 'test'],
      answers: done ? [verdict] : [], reports: done ? [verdict] : [],
      current: done ? verdict : pending,
    };
  });
  assert.deepStrictEqual(row, { sha, frames: expected });
}

export async function check(run) {
  for (const key of ['A', 'B']) {
    for (const mode of Object.keys(stops)) {
      const rows = await run([{ key, mode }]);
      assert.ok(Array.isArray(rows));
      assert.equal(rows.length, 1);
      checkHistory(key, mode, rows[0]);
    }
  }
}
