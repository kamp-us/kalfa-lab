import test from 'node:test'
import assert from 'node:assert/strict'
import { run, scripts } from './examples.mjs'
import { relatedRows } from './command.ts'

function report(index, changed = false) {
  const { reports, rejected } = run(index, changed)
  assert.equal(rejected, false)
  assert.equal(reports.length, 1)
  return reports[0]
}

const at = (index, { location }) => scripts[index].split('\n')[location.line - 1].trim()

test('two uses on the same line point to different causes, including after a rejected report', () => {
  const value = report(0)
  const { declaration, errorHandler } = value.relatedLocations
  assert.match(at(0, declaration), /^\$proposal ->/)
  assert.equal(at(0, errorHandler), 'on NeedsDecision (')
  assert.match(at(0, value), /reason: \$proposal\.patch/)
  assert.deepEqual(run(0, true), { rejected: true, reports: [] })
  assert.deepEqual(report(0), value)

  const unknown = report(1)
  assert.equal(unknown.message, value.message)
  assert.notEqual(unknown.code, value.code)
  assert.equal(at(1, unknown), at(0, value))
  assert.doesNotMatch(scripts[1], /\$proposal ->/)
  assert.deepEqual(relatedRows(unknown), [])
})

test('the same script can show two sources, one source, then both again', () => {
  const both = report(2)
  const one = report(2, true)
  assert.equal(at(2, both), 'on @pr#commented (')
  const [first, second] = both.relatedLocations.sources
  assert.match(at(2, first), /@repair:propose/)
  assert.match(at(2, second), /@verifier:verify/)
  assert.deepEqual(one.relatedLocations.sources, [first])
  assert.deepEqual(relatedRows(one), relatedRows(both).slice(0, 1))
  assert.deepEqual(report(2), both)
})
