#!/usr/bin/env node
import assert from 'node:assert/strict';

const distinct = [
  { commit: 'alpha', repo: 'north' },
  { commit: 'beta', repo: 'south' },
];
const crossed = [
  { commit: 'resolved/gamma', repo: 'west' },
  { commit: 'gamma', repo: 'mirror/west' },
];
const equal = [
  { commit: 'same', repo: 'east' },
  { commit: 'same', repo: 'central' },
];

function receipt({ commit, repo }, swap) {
  const resolved = `resolved/${commit}`;
  return {
    requested: swap ? resolved : commit,
    actual: swap ? commit : resolved,
    owner: repo,
  };
}

export async function check(run) {
  for (const [mode, inputs] of [
    ['original', distinct],
    ['original', equal],
    ['original', crossed],
    ['reverse', distinct],
    ['swap', distinct],
  ]) {
    const replies = inputs.map(input => receipt(input, mode === 'swap'));
    const rows = await run([{ mode, inputs: structuredClone(inputs) }]);
    assert.deepStrictEqual(rows, [{
      opened: ['tree', 'log'],
      checkouts: inputs,
      records: [replies[1], replies[0]],
      replies,
      error: null,
    }], mode);
  }

  for (const [mode, line, column, code] of [
    ['typo', 8, 19, 'fabsh/unknown-name'],
    ['moved', 9, 22, 'fabsh/unknown-name'],
    ['duplicate', 6, 29, 'fabsh/operation-fields'],
    ['old', 6, 20, 'fabsh/operation-fields'],
  ]) {
    const rows = await run([{ mode, inputs: structuredClone(distinct) }]);
    assert.deepStrictEqual(rows, [{
      opened: [], checkouts: [], records: [], replies: [],
      error: { path: 'resolve.fab', line, column, code },
    }], mode);
  }
}
