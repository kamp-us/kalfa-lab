import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execute } from './subject.mjs'
import { native, scripted } from './checks.mjs'

export function ciRoom(folder) {
  const path = folder && join(folder,'checks.fab')
  const checks = path ? scripted({path,text:readFileSync(path,'utf8')}) : native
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
  console.log(checks === native ? 'checks: native' : 'checks: checks.fab')
  for (const {alias,operation,commit} of calls) console.log(`  @${alias}:${operation} ${commit.slice(0,10)}`)
  console.log('Local Git + node --test, simulated GitHub PR. Tests run in sequence; A’s answer waits for push B.')
  for (const [i, { pushes, runs, reports, current }] of rows.entries()) {
    const { op, key } = steps[i]
    const label = sha => `${pushes.find(p => p.sha === sha)?.key ?? '?'} ${sha.slice(0, 10)}`
    const result = row => `${label(row.commit)} ${row.verdict}${row.evidence ? ` (${row.evidence})` : ''}`
    let action = 'reopen PR from disk'
    if (op === 'push') action = `push ${label(pushes.at(-1).sha)}; tested ${label(runs.at(-1).tested)}`
    if (op === 'finish') {
      const incoming = reports.slice(rows[i - 1].reports.length).map(result)
      action = `finish ${key}; report: ${incoming.join(', ') || 'none'}`
    }
    const status = op === 'reopen' ? result(current) : `${label(current.commit)} ${current.verdict}`
    console.log(`${action} | current: ${status}`)
  }
}
