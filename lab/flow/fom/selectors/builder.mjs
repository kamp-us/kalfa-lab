import assert from 'node:assert/strict'

// Catch shared subtrees even if no later write happened to mutate them.
function detached(input, history) {
  const seen = new WeakSet()
  function visit(value, path) {
    if (!value || typeof value !== 'object') return
    assert.ok(!seen.has(value), `shared result at ${path}`)
    seen.add(value)
    for (const [key, child] of Object.entries(value)) visit(child, `${path}.${key}`)
  }
  visit(input, 'input')
  visit(history, 'history')
}

export async function check(run) {
  // Four runs on the same nine steps. Expected delivery indices are explicit,
  // independent of the implementation's comparison and callback machinery.
  const a = { revision: 'v1', verdict: 'hold', evidence: { log: 'x', checks: ['a', 'b', 'c', 'd'] } }
  const reorder = { evidence: { checks: ['a', 'b', 'c', 'd'], log: 'x' }, verdict: 'hold', revision: 'v1' }
  const b = { ...a, evidence: { ...a.evidence, log: 'y' } }
  const c = { ...b, verdict: 'pass' }
  const d = { ...c, evidence: { ...c.evidence, checks: ['b', 'a', 'c', 'd'] } }
  const e = { ...d, revision: 'v2' }
  const f = { ...e, evidence: { ...e.evidence, checks: ['b', 'a', 'z', 'd'] } }
  const values = [a, reorder, b, b, c, d, e, e, f, a]
  const all = [2, 4, 5, 6, 8, 9]
  const summary = v => ({ commit: v.revision, status: v.verdict })
  async function trial(full, mapped, fields, project, deliveries) {
    const source = `outputs ${full} @pr.review\noutputs ${mapped} @pr.review\n  -> { ${fields} }`
    const steps = values.slice(1).map((v, i) => i === 2 ? { op: 'read' } : { op: 'set', value: structuredClone(v) })
    const input = { source, initial: structuredClone(a), steps }
    const before = structuredClone(input)
    let history
    try { history = await run(input) }
    catch (error) { assert.fail(`${source}: unexpected rejection: ${error}`) }
    assert.deepEqual(input, before, 'run mutated its input')
    assert.ok(Array.isArray(history), 'missing history')
    assert.equal(history.length, values.length, 'one snapshot per step plus initial')
    for (const [i, v] of values.entries()) {
      // Compare JSON data, not record prototypes. Check the original references below.
      assert.deepEqual(structuredClone(history[i]), {
        current: { [full]: v, [mapped]: project(v) },
        received: {
          [full]: all.filter(n => n <= i).map(n => values[n]),
          [mapped]: deliveries.filter(n => n <= i).map(n => project(values[n])),
        },
        writes: i < 3 ? i : i - 1,
      }, `${source}: wrong current, deliveries or handler entries after step ${i}`)
    }
    detached(input, history)
  }
  const fields = 'commit: .revision, status: .verdict'
  await trial('review', 'summary', fields, summary, [4, 6, 9])
  await trial('review', 'summary', `${fields}, evidence: .evidence`, v => ({ ...summary(v), evidence: v.evidence }), all)
  await trial('summary', 'review', 'status: .evidence', v => ({ status: v.evidence }), [2, 5, 8, 9])
  await trial('whole', 'brief', 'revision: .verdict', v => ({ revision: v.verdict }), [4, 9])
}
