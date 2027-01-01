import assert from 'node:assert/strict'

// Loading a file need not mean dispatching its calls. Vary receiver names
// independently of release order; a correct verdict can hide a stale checkout
// or swapped evidence, and reopening can hide a briefly green current PR.
const jobs = [
  ['native', 'AB'], ['native', 'BA'],
  ['script', 'AB'], ['script', 'BA'], ['aliases', 'BA'],
  ['broken', 'AB', { path: 'checks.fab', line: 8, column: 6, code: 'fabsh/missing-operation' }],
  ['moved', 'AB', { path: 'checks.fab', line: 9, column: 9, code: 'fabsh/missing-operation' }],
  ['short', 'AB', { path: 'ci.fab', line: 9, column: 6, code: 'fabsh/wrong-input' }],
]

function expected(mode, order, a, b) {
  const pushes = [
    { key: 'A', author: 'human', sha: a },
    { key: 'B', author: 'agent', sha: b },
  ]
  const runs = [
    { commit: a, tested: a, exit: 0 },
    { commit: b, tested: b, exit: 1 },
  ]
  const A = { commit: a, verdict: 'passed', evidence: 'check A passed' }
  const B = { commit: b, verdict: 'failed', evidence: 'check B failed: expected 375 cents, got 128' }
  const pending = commit => ({ commit, verdict: 'pending', evidence: null })
  const reports = order === 'AB' ? [A, B] : [B, A]
  const states = [
    { pushes: [pushes[0]], runs: [runs[0]], reports: [], current: pending(a) },
    { pushes, runs, reports: [], current: pending(b) },
    { pushes, runs, reports: [reports[0]], current: order === 'AB' ? pending(b) : B },
    { pushes, runs, reports, current: B },
    { pushes, runs, reports, current: B },
  ]
  const [git, node] = mode === 'aliases' ? ['tree', 'runner'] : ['git', 'node']
  const calls = mode === 'native' ? [] : [a, b].flatMap(commit => [
    { alias: git, operation: 'checkout', commit },
    { alias: node, operation: 'test', commit },
  ])
  return { states, exits: [0, 1], calls, error: null }
}

export async function check(run) {
  for (const [mode, order, error] of jobs) {
    const label = `${mode} ${order}`
    let rows
    await assert.doesNotReject(async () => { rows = await run([{ mode, order }]) }, label)
    if (error) {
      assert.deepEqual(rows, [{ states: [], exits: [], calls: [], error }], `${label}: reject before work`)
      continue
    }
    const a = rows?.[0]?.states?.[0]?.pushes?.[0]?.sha
    const b = rows?.[0]?.states?.[1]?.pushes?.[1]?.sha
    assert.match(a, /^[0-9a-f]{40}$/, `${label}: push A SHA`)
    assert.match(b, /^[0-9a-f]{40}$/, `${label}: push B SHA`)
    assert.notEqual(a, b, `${label}: reused push SHA`)
    assert.deepEqual(rows, [expected(mode, order, a, b)], label)
  }
}
