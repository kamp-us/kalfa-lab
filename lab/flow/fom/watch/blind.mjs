import assert from 'node:assert/strict';

export async function check(run) {
  for (const [alias, directory, other] of [
    ['files', './exports', './renders'],
    ['incoming', './renders', './exports'],
  ]) {
    const file = `${directory}/draft.txt`;
    const steps = [
      { op: 'start', alias, directory },
      { op: 'scan', path: `${other}/draft.txt` },
      { op: 'scan', path: `${directory}/sub/draft.txt` },
      { op: 'scan', path: file },
      { op: 'restart' },
      { op: 'scan', path: file },
      { op: 'scan', path: `${directory}/` },
      { op: 'scan', path: `${directory}/.` },
      { op: 'scan', path: `${directory}/..` },
      { op: 'scan', path: `${directory}/.hidden` },
    ];
    const rows = await run(steps);
    assert.ok(Array.isArray(rows));
    assert.equal(rows.length, steps.length);
    const notebook = rows[0]?.notebook;
    assert.ok(typeof notebook === 'string' && notebook.length > 0);
    const inputs = [], events = [], reviews = [], reports = [];
    const seen = new Set();
    for (const [i, step] of steps.entries()) {
      const row = rows[i];
      if (step.op === 'scan') {
        const change = row?.inputs?.[inputs.length]?.change;
        assert.ok(typeof change === 'string' && change.length > 0);
        assert.ok(!seen.has(change));
        seen.add(change);
        const input = { path: step.path, change };
        inputs.push(input);
        if (step.path === file || step.path === `${directory}/.hidden`) {
          events.push(input);
          reviews.push({ ...input, notes: [] });
          reports.push({ ...input, ids: [] });
        }
      }
      assert.deepEqual(row, {
        alias, notebook, args: { path: directory }, inputs, events, reviews, reports,
      });
    }
  }
}
