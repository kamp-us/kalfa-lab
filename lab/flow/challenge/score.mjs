import { run } from 'node:test'
import { calls } from './compile.ts'

const [, , suite] = process.argv
let passed = 0, assertions = 0, errors = 0
for await (const { type, data } of run({ files: [suite], isolation: 'none' })) {
  if (type === 'test:pass' && !data.skip && !data.todo) passed++
  if (type !== 'test:fail') continue
  const cause = data.details.error.cause
  if (cause?.code === 'ERR_ASSERTION') assertions++
  else errors++
  console.error(process.env.VARIANT, suite, data.name, cause)
}
console.log(JSON.stringify({ passed, assertions, errors, calls }))
