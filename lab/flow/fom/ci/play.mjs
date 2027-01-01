import { declarations, execute } from './subject.mjs'

export const ciRoom = {declarations, play}

async function play({plan}) {
  const steps = [
    { op: 'push', key: 'A', author: 'human', verdict: 'passed' },
    { op: 'push', key: 'B', author: 'agent', verdict: 'failed' },
    { op: 'finish', key: 'A' },
    { op: 'finish', key: 'B' },
    { op: 'reopen' },
  ]
  const rows = await execute(steps, plan)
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
