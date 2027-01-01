import { readFileSync } from 'node:fs'
import { run, source } from './subject.mjs'

const [file, ...extra] = process.argv.slice(2)
const text = file && readFileSync(file, 'utf8')
if (extra.length || text !== source) {
  console.error('--ci expects the unchanged lab/flow/fom/ci/ci.fab example')
  process.exitCode = 2
} else {
  const steps = [
    { op: 'push', key: 'A', author: 'human', verdict: 'passed' },
    { op: 'push', key: 'B', author: 'agent', verdict: 'failed' },
    { op: 'finish', key: 'A' },
    { op: 'finish', key: 'B' },
    { op: 'reopen' },
  ]
  console.log('Local Git + node --test, simulated GitHub PR. Tests run in sequence; A’s answer waits for push B.')
  const rows = await run(steps, text)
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
    console.log(`${action} | current: ${result(current)}`)
  }
}
