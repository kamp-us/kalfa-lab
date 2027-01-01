import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { run } from './subject.mjs'

const source = readFileSync('remind.fab', 'utf8')
const start = 'remind with { book: @mine } as today'
const [header, first, second] = source.split(/(?=^on @)/m)
const alias = /audit as (\w+)/.exec(header)[1]
const directory = /watch --path "([^"]+)"/.exec(header)[1]
const mistake = `@${alias}:review`
const event = {path:directory + '/mix.wav', change:'1'}
const steps = [{op:'scan', ...event}]
// The parser gives $watch and watch the same text but different kinds.
for (const [name, line] of [['watch', 4], ['brief', 5], ['audit', 6], ['remind', 1]]) {
  const caller = name === 'remind'
  for (const prefix of ['', '\n  ']) {
    const reference = prefix + '$' + name
    const request = {
      source: caller ? source : source.replace(`\n${name} `, `\n${reference} `),
      start: caller ? reference + start.slice(name.length) : start,
      steps, get notes() { assert.fail('read notebook before rejecting reference') },
    }
    await assert.rejects(run(request), ({diagnostic}) => {
      assert.equal(diagnostic.declared.code, 'remind/program-reference')
      assert.deepEqual(diagnostic.fields.location, {
        _tag:'repo', path:caller ? 'start.fab' : 'remind.fab',
        line:prefix ? line + 1 : line, column:prefix ? 3 : 1,
      })
      return true
    })
  }
}
for (const text of [source, header + second + '\n' + first]) {
  const [control] = await run({source:text, start, notes:[], steps})
  assert.deepEqual(control.audit, [event])
  assert.deepEqual(control.public, [{...event, ids:[]}])
  for (const prefix of ['', '\n       ']) {
    const broken = text.replace(`@${alias}:record`, prefix + mistake)
    const lines = broken.split('\n')
    const index = lines.findIndex(line => line.includes(mistake))
    assert.ok(index >= 0)
    const expected = {_tag:'repo', path:'remind.fab', line:index+1, column:lines[index].indexOf(mistake)+1}
    let started = false
    const request = {source:broken, start, steps, get notes() { started = true; return [] }}
    await assert.rejects(run(request), error => {
      const report = error.diagnostic
      assert.equal(report.declared.code, 'remind/unknown-operation')
      assert.deepEqual(report.fields.location, expected)
      assert.equal(report.fields.message, error.message)
      console.log(report.declared.code, report.fields)
      return true
    })
    assert.equal(started, false)
  }
}
