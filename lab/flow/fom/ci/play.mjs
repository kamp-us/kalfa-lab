import { readFileSync } from 'node:fs'
import { run } from './subject.mjs'
import { formatLocation } from '@kalfa/diagnostics/Diagnostic'

const [file, ...extra] = process.argv.slice(2)
const text = file && readFileSync(file, 'utf8')
if (extra.length || !text) {
  console.error('usage: ./fabsh --ci FILE')
  process.exitCode = 2
} else {
  try { await play(text) }
  catch (error) {
    const report = error.diagnostic?.fields
    const where = report?.location ? formatLocation({...report.location,path:file}) : file
    console.error(`${where}: ${report?.message ?? error.message}`)
    if (report?.hint) console.error(report.hint)
    process.exitCode = 1
  }
}

async function play(text) {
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
    const status = op === 'reopen' ? result(current) : `${label(current.commit)} ${current.verdict}`
    console.log(`${action} | current: ${status}`)
  }
}
