#!/usr/bin/env node
import assert from 'node:assert/strict';

function source(final) {
  const name = final ? 'received!' : 'received';
  return `events ${name} { commentId }
on @pr#commented
  -> { commentId: .id }
  -> #${name}`;
}

const inspect = { op: 'inspect' };
const restart = { op: 'restart' };
const parent = id => ({ op: 'parent', id });
const comment = (id, cut) => ({
  op: 'comment', id, body: 'private\n{"commentId":"decoy"} 📨',
  ...(cut ? { cut } : {})
});

const scenarios = [
  ['ordinary remains live', false, [
    inspect, comment('001'), comment('1', 'saved'), restart, restart,
    comment('A2', 'audited'), restart, comment('a2')
  ]],
  ['final without crash', true, [
    comment('000'), comment('0'), parent('P1'), restart, comment('B'), inspect
  ]],
  ['final saved before dispatch', true, [
    comment('01F', 'saved'), restart, comment('1F'), parent('P2'), restart, inspect
  ]],
  ['final recipient committed', true, [
    comment('C3', 'audited'), restart, restart, comment('C4'), parent('P3'), inspect
  ]],
  ['save order beats offer order', true, [
    { op: 'race', first: 'Z9', second: 'A1' }, comment('D'), restart, inspect
  ]],
  ['race winner survives crash', true, [
    { op: 'race', first: '002', second: '2', cut: 'saved' },
    restart, restart, comment('E'), parent('P4'), inspect
  ]]
];

function event(commentId) {
  return { name: 'received', data: { commentId } };
}

function expected(final, steps) {
  const ids = [], pings = [];
  return steps.map(step => {
    if (step.op === 'parent') pings.push(step.id);
    if ((!final || !ids.length) && ['comment', 'race'].includes(step.op)) {
      ids.push(step.op === 'race' ? step.first : step.id);
    }
    // A saved cut always precedes a restart; only that snapshot lacks delivery.
    const pending = step.cut === 'saved';
    return {
      handled: [...ids], events: ids.map(event),
      ending: final && ids.length ? event(ids[0]) : null,
      audit: (pending ? ids.slice(0, -1) : ids).map(event),
      parent: [...pings], exit: pending ? 71 : step.cut === 'audited' ? 72 : null
    };
  });
}

export async function check(run) {
  for (const [label, final, steps] of scenarios) {
    const want = expected(final, steps);
    let actual;
    try {
      actual = await run({ source: source(final), steps: structuredClone(steps) });
    } catch (error) {
      assert.fail(`${label}: run rejected: ${error}`);
    }
    assert.ok(Array.isArray(actual), `${label}: expected snapshot array`);
    assert.equal(actual.length, want.length, `${label}: snapshot count`);
    want.forEach((snapshot, i) => {
      assert.deepStrictEqual(actual[i], snapshot, `${label}: step ${i + 1} (${steps[i].op})`);
    });
  }
}
