#!/usr/bin/env node
import assert from 'node:assert/strict'

const distinct = [
  { commit: 'alpha', repo: 'north' },
  { commit: 'beta', repo: 'south' },
]
const equal = [
  { commit: 'same', repo: 'same' },
  { commit: 'same', repo: 'same' },
]
const crossed = [
  { commit: 'branch', repo: 'mirror/project' },
  { commit: 'resolved/branch', repo: 'project' },
]

function success(mode, inputs) {
  const replies = inputs.map(({ commit, repo }) => {
    const resolved = `resolved/${commit}`
    return {
      requested: mode === 'swap' ? resolved : commit,
      actual: mode === 'swap' ? commit : resolved,
      owner: repo,
    }
  })
  return {
    opened: ['tree', 'log'], checkouts: inputs,
    records: [replies[1], replies[0]], replies, error: null,
  }
}

function failure(line, column, code) {
  return {
    opened: [], checkouts: [], records: [], replies: [],
    error: { path: 'resolve.fab', line, column, code },
  }
}

export async function check(run) {
  for (const [mode, inputs, invalid] of [
    ['original', distinct],
    ['original', equal],
    ['original', crossed],
    ['reverse', distinct],
    ['swap', crossed],
    ['typo', distinct, failure(8, 19, 'fabsh/unknown-name')],
    ['moved', distinct, failure(9, 22, 'fabsh/unknown-name')],
    ['duplicate', distinct, failure(6, 29, 'fabsh/operation-fields')],
    ['old', distinct, failure(6, 20, 'fabsh/operation-fields')],
  ]) {
    const expected = invalid ?? success(mode, inputs)
    const rows = await run([{ mode, inputs: structuredClone(inputs) }])
    assert.deepStrictEqual(rows, [expected], `${mode}: ${JSON.stringify(inputs)}`)
  }
}
