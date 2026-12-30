// One fresh process per suite and reader. A crash isn't an assertion.
import { run } from 'node:test'
import { calls, cases } from './subject.mjs'

const [name, suite] = process.argv.slice(2)
if (name !== 'installed' && !Object.hasOwn(cases, name)) throw Error(name)
let assertions = 0
let errors = 0
let passed = 0
for await (const { type, data } of run({ files: [suite], isolation: 'none' })) {
  if (type === 'test:pass' && !data.skip && !data.todo) passed++
  if (type !== 'test:fail') continue
  const error = data.details.error.cause
  if (error?.code === 'ERR_ASSERTION') assertions++
  else errors++
  console.error(name, suite, data.name, error)
}
console.log(JSON.stringify({ passed, assertions, errors, calls }))
