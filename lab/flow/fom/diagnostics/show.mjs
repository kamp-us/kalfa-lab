import { cases } from './cases.mjs'
import { check } from './report.ts'

for (const text of Object.values(cases)) {
  const result = check(text)
  if (result.kind !== 'invalid') throw new Error('Expected a failed check')
  console.log(JSON.stringify({ script: text, report: result.report }))
}
