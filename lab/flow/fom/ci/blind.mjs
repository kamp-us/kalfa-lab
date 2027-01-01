import assert from 'node:assert/strict';

const push = (key, author, verdict) => ({ op: 'push', key, author, verdict });
const finish = key => ({ op: 'finish', key });
const read = () => ({ op: 'read' });
const reopen = () => ({ op: 'reopen' });

async function history(run, steps) {
  const rows = await run(steps.map(step => ({ ...step })));
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, steps.length);

  const pushes = [], runs = [], reports = [];
  const jobs = new Map();
  let current = null;
  for (const [i, step] of steps.entries()) {
    const row = rows[i];
    const label = `step ${i + 1}: ${step.op} ${step.key ?? ''}`;
    if (step.op === 'push') {
      const { key, author, verdict } = step;
      const sha = row.pushes[pushes.length].sha;
      assert.equal(typeof sha, 'string', label);
      assert.notEqual(sha, '', label);
      assert.ok(!pushes.some(p => p.sha === sha), label);
      pushes.push({ key, author, sha });
      runs.push({ commit: sha, tested: sha, exit: verdict === 'passed' ? 0 : 1 });
      jobs.set(key, { commit: sha, verdict });
      current = { commit: sha, verdict: 'pending', evidence: null };
    } else if (step.op === 'finish') {
      const { commit, verdict } = jobs.get(step.key);
      const { evidence } = row.reports[reports.length];
      assert.equal(typeof evidence, 'string', label);
      assert.match(evidence, new RegExp(`check ${step.key}\\b`), label);
      assert.match(evidence, new RegExp(`\\b${verdict}\\b`), label);
      reports.push({ commit, verdict, evidence });
      if (current.commit === commit) current = { commit, verdict, evidence };
    }
    assert.deepEqual(row, { pushes, runs, reports, current }, label);
  }
}

export async function check(run) {
  await history(run, [
    read(), push('A', 'agent', 'passed'), push('B', 'human', 'failed'),
    finish('A'), read(), finish('B'), reopen(), read(),
  ]);
  await history(run, [
    push('C', 'agent', 'failed'), push('A', 'human', 'failed'),
    push('B', 'agent', 'passed'), finish('B'), finish('A'), read(),
    finish('C'), read(), reopen(), read(),
  ]);
}
