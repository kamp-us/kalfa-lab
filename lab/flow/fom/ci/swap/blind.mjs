import assert from 'node:assert/strict';

const jobs = [
  ['broken', 'AB', 'checks.fab', 8, 6, 'fabsh/missing-operation'],
  ['moved', 'AB', 'checks.fab', 9, 9, 'fabsh/missing-operation'],
  ['short', 'AB', 'ci.fab', 9, 6, 'fabsh/wrong-input'],
  ['native', 'AB'], ['native', 'BA'],
  ['script', 'AB'], ['script', 'BA'], ['aliases', 'BA'],
];

function expected(row, mode, order) {
  const a = row?.states?.[0]?.pushes?.[0]?.sha;
  const b = row?.states?.[1]?.pushes?.[1]?.sha;
  for (const sha of [a, b]) assert.match(sha, /^[0-9a-f]{40}$/);
  assert.notEqual(a, b);

  const pushes = [
    { key: 'A', author: 'human', sha: a },
    { key: 'B', author: 'agent', sha: b },
  ];
  const runs = [
    { commit: a, tested: a, exit: 0 },
    { commit: b, tested: b, exit: 1 },
  ];
  const A = { commit: a, verdict: 'passed', evidence: 'check A passed' };
  const B = { commit: b, verdict: 'failed', evidence: 'check B failed: expected 375 cents, got 128' };
  const reports = order === 'AB' ? [A, B] : [B, A];
  const pending = commit => ({ commit, verdict: 'pending', evidence: null });
  const states = [
    { pushes: pushes.slice(0, 1), runs: runs.slice(0, 1), reports: [], current: pending(a) },
    { pushes, runs, reports: [], current: pending(b) },
    { pushes, runs, reports: reports.slice(0, 1), current: order === 'AB' ? pending(b) : B },
    { pushes, runs, reports, current: B },
    { pushes, runs, reports, current: B },
  ];
  const [checkout, test] = mode === 'aliases' ? ['tree', 'runner'] : ['git', 'node'];
  const calls = mode === 'native' ? [] : [a, b].flatMap(commit => [
    { alias: checkout, operation: 'checkout', commit },
    { alias: test, operation: 'test', commit },
  ]);
  return { states, exits: [0, 1], calls, error: null };
}

export async function check(run) {
  for (const [mode, order, path, line, column, code] of jobs) {
    const rows = await run([{ mode, order }]);
    const answer = path
      ? { states: [], exits: [], calls: [], error: { path, line, column, code } }
      : expected(rows?.[0], mode, order);
    assert.deepStrictEqual(rows, [answer], `${mode} ${order}`);
  }
}
