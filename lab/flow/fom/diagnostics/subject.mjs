import { check as compile } from './report.ts'
import { change } from './variants.mjs'

const version = process.env.DIAGNOSTIC_VARIANT ?? 'original'
let calls = 0
export function check(text) {
  if (++calls > 24) throw new Error('More than 24 checks')
  const result = compile(text)
  return change(version, text, result)
}
