import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

// Each trace entry is a complete value, not a patch. null denotes a read.
function record(revision, verdict, log, checks, reverse = false) {
  return reverse
    ? { evidence: { checks, log }, verdict, revision }
    : { revision, verdict, evidence: { log, checks } };
}

const a = record('r1', 'wait', 'first', ['build', 'lint']);
const b = record('r1', 'wait', 'first', ['lint', 'build']);
const reordered = record('r1', 'wait', 'first', ['lint', 'build'], true);
const c = record('r1', 'pass', 'first', ['lint', 'build']);
const d = record('r2', 'pass', 'first', ['lint', 'build']);
const e = record('r2', 'pass', 'next', ['lint', 'build']);
const pair = [a, b, b, reordered, null, c, d, e, a];
const basic = [['commit', 'revision'], ['status', 'verdict']];
const empty = record('', '', '', []);
const extra = record('', '', '', ['']);
const twice = record('', '', '', ['', '']);
const cases = [
  ['review', 'summary', basic, pair],
  ['review', 'summary', [...basic, ['evidence', 'evidence']], pair],
  ['summary', 'review', [['facts', 'evidence']], [empty, null, extra, twice, extra, empty]],
  ['whole', 'state', [['commit', 'verdict']], [a, b, c, d, c, b]],
  ['audit', 'head', [['status', 'revision']], [d, c, b, a, d, null]],
  ['all', 'part', [['revision', 'evidence'], ['verdict', 'revision']], [b, reordered, c, d, e, e]],
];

function experiment([full, mapped, fields, trace]) {
  const body = fields.map(([key, field]) => `${key}: .${field}`).join(', ');
  const source = `outputs ${full} @pr.review\noutputs ${mapped} @pr.review\n  -> { ${body} }`;
  const initial = structuredClone(trace[0]);
  const steps = trace.slice(1).map(value => value === null
    ? { op: 'read' } : { op: 'set', value: structuredClone(value) });

  // Model transitions from the fixture alone, before the subject sees its input.
  const select = value => ({
    [full]: value,
    [mapped]: Object.fromEntries(fields.map(([key, field]) => [key, value[field]])),
  });
  let current = select(trace[0]);
  const received = { [full]: [], [mapped]: [] };
  let writes = 0;
  const snapshot = () => structuredClone({ current, received, writes });
  const expected = [snapshot()];
  for (const value of trace.slice(1)) {
    if (value !== null) {
      writes++;
      const next = select(value);
      for (const name of [full, mapped]) {
        if (!isDeepStrictEqual(current[name], next[name])) received[name].push(next[name]);
      }
      current = next;
    }
    expected.push(snapshot());
  }
  return { input: { source, initial, steps }, expected };
}

// Track object ownership across snapshot boundaries, even for equal histories.
// Compare JSON content, not the prototype or insertion order of a record.
function inspect(value, owners, owner) {
  if (value === null || typeof value !== 'object') return value;
  const prior = owners.get(value);
  assert.ok(prior === undefined || prior === owner, `${owner} shares a reference with ${prior}`);
  owners.set(value, owner);
  if (Array.isArray(value)) {
    assert.equal(Object.keys(value).length, value.length, `${owner}: unexpected array keys`);
    return value.map(item => inspect(item, owners, owner));
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, inspect(item, owners, owner)]));
}

export async function check(run) {
  const owners = new WeakMap();
  const completed = [];
  for (const spec of cases) {
    const { input, expected } = experiment(spec);
    const label = `case ${completed.length + 1}: ${input.source}`;
    try {
      inspect(input, owners, `${label} input`);
      const actual = await run(input);
      const verify = () => {
        assert.ok(Array.isArray(actual), `${label}: expected snapshot array`);
        assert.equal(actual.length, expected.length, `${label}: snapshot count`);
        expected.forEach((snapshot, i) => {
          const where = `${label}, snapshot ${i}`;
          assert.deepStrictEqual(inspect(actual[i], owners, where), snapshot, where);
        });
      };
      completed.push(verify);
      for (const checkAgain of completed) checkAgain();
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      assert.fail(`${label}: ${String(error)}`);
    }
  }
}
