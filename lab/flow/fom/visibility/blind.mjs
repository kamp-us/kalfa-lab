import assert from 'node:assert/strict';

const path = 'lab/a.b[1]';
const steps = [
  { op: 'inspect' },
  { op: 'export', path, change: 'created', notes: [
    { id: 91, text: 'lab/a.b[1]:private first: detail' },
    { id: 4, text: 'lab/axb1:regex lookalike' },
    { id: 0, text: 'lab/a.b[1]:' },
    { id: 7, text: ' lab/a.b[1]:leading space' },
    { id: 9, text: 'lab/a.b[1]x:longer' },
    { id: 2, text: 'lab/a.b[1] :spaced' },
    { id: 35, text: 'lab/a.b[1]:private first: detail' },
    { id: 1, text: 'lab/a.b[1]' },
  ] },
  { op: 'restart' },
  { op: 'inspect' },
  { op: 'inspect' },
  { op: 'export', path: 'lab/a', change: 'edited', notes: [
    { id: 91, text: 'lab/a.b[1]:old path only' },
    { id: 8, text: 'elsewhere:lab/a:embedded' },
  ] },
  { op: 'export', path, change: 'cleared', notes: [] },
  { op: 'export', path, change: 'restored', notes: [
    { id: 91, text: 'no longer matches' },
    { id: 4, text: 'lab/a.b[1]:new private row\nsecond line' },
  ] },
  { op: 'restart' },
  { op: 'inspect' },
  { op: 'inspect' },
  { op: 'export', path: 'lab/a', change: 'renamed', notes: [
    { id: 8, text: 'lab/a: private final row' },
    { id: 4, text: 'LAB/a:wrong case' },
  ] },
];

// Hand-selected row positions, independent of any matching implementation.
const matches = [[0, 2, 6], [], [], [1], [0]];

function expected(forward) {
  const inputs = [], replies = [], emitted = [];
  return steps.map(step => {
    if (step.op === 'export') {
      const { path, change, notes } = step;
      const selected = matches[inputs.length].map(i => notes[i]);
      inputs.push({ path, change, notes });
      replies.push({ path, change, notes: selected });
      emitted.push({ name: 'reported', data: { path, change, ids: selected.map(n => n.id) } });
    }
    return structuredClone({
      inputs, replies, emitted,
      history: forward ? emitted : [], received: forward ? emitted : [],
      reads: inputs.length, sends: inputs.length,
    });
  });
}

export async function check(run) {
  for (const forward of [true, false]) {
    const label = `forward=${forward}`;
    const wanted = expected(forward);
    let actual;
    try {
      actual = await run({ forward, steps: structuredClone(steps) });
    } catch (error) {
      assert.fail(`${label}: run threw: ${String(error)}`);
    }
    assert.ok(Array.isArray(actual), `${label}: expected an array of snapshots`);
    assert.equal(actual.length, steps.length, `${label}: expected one snapshot per step`);
    for (const [i, step] of steps.entries()) {
      const where = `${label}, step ${i + 1} (${step.change ?? step.op})`;
      assert.ok(actual[i] && typeof actual[i] === 'object', `${where}: missing snapshot`);
      for (const key of Object.keys(wanted[i])) {
        assert.deepStrictEqual(actual[i][key], wanted[i][key], `${where}: incorrect ${key}`);
      }
      assert.deepStrictEqual(actual[i], wanted[i], `${where}: unexpected snapshot shape`);
    }
  }
}
