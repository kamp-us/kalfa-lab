import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { plan } from '../composition/plan.mjs'
import { run } from './subject.mjs'

const source = readFileSync('remind.fab', 'utf8')
const start = 'remind with { book: @mine } as today'
let opened = 0
// prepare() must get these texts before it can seed either notebook.
const books = { get mine() { opened++; return [] }, get can() { opened++; return [] } }
assert.equal(plan(source, start, books).selected, 'mine')
async function rejected(text, command, code, path, line, column) {
  await assert.rejects(run({source:text, start:command, books, steps:[{op:'inspect'}]}), error => {
    const report = error.diagnostic
    assert.equal(report.declared.code, code)
    assert.deepEqual(report.fields.location, {_tag:'repo', path, line, column})
    console.log(code, report.fields)
    return true
  })
  assert.equal(opened, 0)
}
for (const [prefix, line, column] of [['',1,21], ['\n  ',2,23]]) {
  await rejected(source, prefix + start.replace('@mine','@absent'), 'remind/missing-notebook', 'start.fab', line, column)
}
await rejected(source, 'remind as today', 'remind/missing-notebook', 'start.fab', 1, 1)
for (const [prefix, line, column] of [['',1,35], ['\n  ',2,37]]) {
  await rejected(source, prefix + 'remind with { book: @mine, other: @gone } as today',
    'remind/missing-notebook', 'start.fab', line, column)
}
for (const [name, line] of [['watch', 4], ['brief', 5]]) {
  const text = source.replace(`\n${name} `, `\n$${name} `)
  await rejected(text, start, 'remind/program-reference', 'remind.fab', line, 1)
  const moved = text.replace(`\n$${name}`, `\n\n  $${name}`)
  await rejected(moved, start, 'remind/program-reference', 'remind.fab', line + 1, 3)
}
await rejected(source, '$' + start, 'remind/program-reference', 'start.fab', 1, 1)
await rejected(source, '\n  $' + start, 'remind/program-reference', 'start.fab', 2, 3)
const bad = source.replace('@book.active', '@book.archive')
assert.equal(bad.split('\n')[9].indexOf('@book.archive') + 1, 45)
await rejected(bad, start, 'remind/unknown-output', 'remind.fab', 10, 45)
await rejected(bad.replace('@book.archive','\n    @book.archive'), start, 'remind/unknown-output', 'remind.fab', 11, 5)
