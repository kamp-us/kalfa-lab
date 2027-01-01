import { readFileSync } from 'node:fs'
import { record } from './subject.mjs'

const [file, start = 'remind with { book: @mine } as today'] = process.argv.slice(2)
const path = './exports/mix.wav'
const scan = change => ({op:'scan', path, change})
const books = {
  mine: [`${path}: lift the vocals`, './exports/demo.wav: trim intro', `${path}: check bass`],
  can: [`${path}: soften drums`, './exports/demo.wav: fade out', `${path}: cut reverb`],
}
const steps = [
  {op:'offline'}, scan('A'), scan('B'), {op:'restart'}, {op:'restart'},
  {op:'archive', book:'can', id:7}, {op:'online'}, scan('C'),
]

try {
  const source = readFileSync(file, 'utf8')
  const { snapshots, raw } = await record({source, start, books, steps})
  if (process.env.RAW) {
    console.log(JSON.stringify({source, start, books, steps, snapshots, raw}))
  } else {
    console.log(`Simulated exports — ${file}\n${start}`)
    console.log('Private starting notes (IDs 7, 8, 9):', JSON.stringify(books))
    for (const [i, state] of snapshots.entries()) {
      console.log(`\n${i + 1}. ${JSON.stringify(steps[i])}  pending: ${JSON.stringify(state.pending)}`)
      // Snapshots are cumulative. Show only observations added by this step.
      for (const [key, label] of Object.entries({
        auditSends: 'Audit send', auditLookups: 'Audit lookup', audit: 'Audit entry',
        reads: 'Private read', inputs: 'Private Brief input', public: 'Public report',
      })) {
        const previous = snapshots[i - 1]?.[key].length ?? 0
        for (const row of state[key].slice(previous)) console.log(`   ${label}: ${JSON.stringify(row)}`)
      }
    }
  }
} catch (error) {
  const report = error.diagnostic
  if (!report) throw error
  console.error(`${file}: ${report.declared.code}: ${error.message}`)
  console.error(JSON.stringify(report.fields, null, 2))
  process.exitCode = 1
}
