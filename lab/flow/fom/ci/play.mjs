import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execute } from './subject.mjs'
import { native, scripted } from './checks.mjs'

export function ciRoom(root) {
  let checks = native
  if (root) {
    // The mounted file has one repo-relative diagnostic location, regardless
    // of how the caller spelled its own path or where the command was run.
    const path = 'examples/ci/programs/checks.fab'
    try { checks = scripted({path,text:readFileSync(join(root,path),'utf8')}) }
    catch (error) {
      // Never blame the caller for a syntax error in its dependency.
      if (!error.diagnostic) throw Object.assign(error, {sourcePath:path})
      throw error
    }
  }
  return {declarations:checks.declarations, play:({plan}) => play(plan,checks)}
}

async function play(plan, checks) {
  const steps = [
    { op: 'push', key: 'A', author: 'human', verdict: 'passed' },
    { op: 'push', key: 'B', author: 'agent', verdict: 'failed' },
    { op: 'finish', key: 'A' },
    { op: 'finish', key: 'B' },
    { op: 'reopen' },
  ]
  const calls = []
  const rows = await execute(steps, plan, checks, call => calls.push(call))
  console.log(checks === native ? 'checks: native' : 'checks: programs/checks.fab')
  for (const {alias,operation,commit} of calls) console.log(`  @${alias}:${operation} ${commit.slice(0,10)}`)
  console.log(rows.at(-1).runs.length
    ? 'Local Git + node --test, simulated GitHub PR. Tests run in sequence; A’s answer waits for push B.'
    : 'Local Git, simulated GitHub PR. No test process ran.')
  for (const [i, { pushes, runs, reports, current }] of rows.entries()) {
    const { op, key } = steps[i]
    const label = sha => `${pushes.find(p => p.sha === sha)?.key ?? '?'} ${sha.slice(0, 10)}`
    const result = row => `${label(row.commit)} ${row.verdict}${row.evidence ? ` (${row.evidence})` : ''}`
    let action = 'reopen PR from disk'
    if (op === 'push') {
      const {sha} = pushes.at(-1)
      const run = runs.find(row => row.commit === sha)
      action = `push ${label(sha)}; ${run ? `tested ${label(run.tested)}` : 'no test'}`
    }
    if (op === 'finish') {
      const incoming = reports.slice(rows[i - 1].reports.length).map(result)
      action = `finish ${key}; report: ${incoming.join(', ') || 'none'}`
    }
    const status = op === 'reopen' ? result(current) : `${label(current.commit)} ${current.verdict}`
    console.log(`${action} | current: ${status}`)
  }
}
