import { finished } from 'node:stream/promises'
import { run } from 'node:test'
import { calls, crashes } from './compile.ts'

const [, , suite] = process.argv
let passed = 0, assertions = 0, errors = 0
// The suites are serial. Consume crashes synchronously at each test boundary,
// including when assert.throws accepted the exception and the test passed.
const results = run({ files: [suite], isolation: 'none', concurrency: 1 })
results.on('test:complete', ({ name, details, skip, todo }) => {
  if (crashes.length) {
    errors++
    console.error(process.env.VARIANT, suite, name, 'compiler crash', crashes.splice(0))
  } else if (details.passed) {
    if (!skip && !todo) passed++
  } else {
    const cause = details.error.cause
    if (cause?.code === 'ERR_ASSERTION') assertions++
    else errors++
    console.error(process.env.VARIANT, suite, name, cause)
  }
})
await finished(results.resume())
console.log(JSON.stringify({ passed, assertions, errors, calls }))
