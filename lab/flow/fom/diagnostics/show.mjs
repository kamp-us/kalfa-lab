import { cases } from './cases.mjs'
import { check } from './report.ts'

const named = cases.refused.replace('-> { commentId:', '$decision -> { commentId:')
for (const text of [cases.absent, cases.refused, named]) {
  const result = check(text)
  if (result.kind !== 'invalid') throw new Error('Expected a failed check')
  console.log(JSON.stringify({ script: text, report: result.report }))
}
