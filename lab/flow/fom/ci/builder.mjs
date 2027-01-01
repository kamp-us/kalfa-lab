import assert from 'node:assert/strict'

const push = (key, author, verdict) => ({ op: 'push', key, author, verdict })
const finish = key => ({ op: 'finish', key })

function history(a, b, first, second) {
  return [
    push('A', 'human', a), push('B', 'agent', b),
    finish(first), finish(second), { op: 'reopen' },
    push('C', 'human', b), finish('C'), { op: 'reopen' }, { op: 'read' },
  ]
}

async function verify(run, steps) {
  const rows = await run(steps.map(step => ({ ...step })))
  assert.ok(Array.isArray(rows))
  assert.equal(rows.length, steps.length)
  const pushes = [], runs = [], reports = []
  const jobs = new Map()
  let current = null

  for (const [index, step] of steps.entries()) {
    const row = rows[index]
    const where = `${steps[0].verdict} A, step ${index + 1}: ${step.op} ${step.key ?? ''}`
    if (step.op === 'push') {
      const { key, author, verdict } = step
      const sha = row.pushes[pushes.length]?.sha
      assert.ok(typeof sha === 'string' && sha.length > 0, `${where}: missing SHA`)
      assert.ok(!pushes.some(p => p.sha === sha), `${where}: reused SHA`)
      pushes.push({ key, author, sha })
      runs.push({ commit: sha, tested: sha, exit: verdict === 'passed' ? 0 : 1 })
      jobs.set(key, { commit: sha, verdict })
      current = { commit: sha, verdict: 'pending', evidence: null }
    } else if (step.op === 'finish') {
      const { commit, verdict } = jobs.get(step.key)
      const evidence = row.reports[reports.length]?.evidence
      assert.equal(typeof evidence, 'string', `${where}: missing evidence`)
      assert.match(evidence, new RegExp(`\\bcheck ${step.key}\\b`), `${where}: test name`)
      assert.match(evidence, new RegExp(`\\b${verdict}\\b`), `${where}: test verdict`)
      const report = { commit, verdict, evidence }
      reports.push(report)
      if (commit === current.commit) current = report
    }
    assert.deepEqual(row.pushes, pushes, `${where}: pushes`)
    assert.deepEqual(row.runs, runs, `${where}: runner starts, snapshots and exits`)
    assert.deepEqual(row.reports, reports, `${where}: published history`)
    assert.deepEqual(row.current, current, `${where}: current result`)
  }
}

export async function check(run) {
  await verify(run, history('passed', 'failed', 'A', 'B'))
  await verify(run, history('failed', 'passed', 'B', 'A'))
}
