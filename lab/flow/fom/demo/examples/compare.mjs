import assert from 'node:assert/strict'
import { compareSuites } from '../../prompt/comparison.mjs'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'

// Each FILE invocation is a separate one-step history. Keep checks and edits
// on the single-request interface, including isolated replays of changed jobs.
const history = single => async ([request]) => [await single(request)]
const single = historyRun => async request => (await historyRun([request]))[0]
const suite = check => async historyRun => {
  try { await check(single(historyRun)) }
  catch (error) {
    // Both authors add request context to their assertion errors. Don't
    // mistake a harness exception or a parsing crash for a caught fault.
    if (error.cause?.code === 'ERR_ASSERTION') throw error.cause
    throw error
  }
}

function observation({status, stdout, stderr}) {
  const shas = new Map()
  function identity(sha) {
    if (!shas.has(sha)) shas.set(sha, shas.size)
    return shas.get(sha)
  }
  const lines = stdout.split('\n').map(line => {
    const tool = /^\s*(@\S+:(?:checkout|test)) ([0-9a-f]{10})$/.exec(line)
    if (tool) return {call:tool[1], commit:identity(tool[2])}
    const call = /^\s*([@#]\S+)\s+([\[{].*)$/.exec(line)
    if (call) {
      // Deep comparison ignores object key order but preserves arrays and types.
      try { return {call:call[1], data:JSON.parse(call[2])} }
      catch { return line }
    }
    // Assign identities once per invocation, not once per line. Retain broken
    // spellings and every occurrence, including current and reopened commits.
    if (!/^(push |finish |reopen PR )/.test(line)) return line
    return line.split(/\b([0-9a-f]{10})\b/).map((part, index) => {
      if (index % 2 === 0) return part
      return identity(part)
    })
  })
  return {status, stdout:lines, stderr}
}

// A renamed SHA must agree between the receiver and the push, too.
const trace = (test, push) => observation({stdout:`  @abcdef0123:test ${test}\npush A ${push}`})
assert.deepEqual(trace('aaaaaaaaaa','aaaaaaaaaa'),trace('bbbbbbbbbb','bbbbbbbbbb'))
assert.notDeepEqual(trace('aaaaaaaaaa','aaaaaaaaaa'),trace('bbbbbbbbbb','aaaaaaaaaa'))

await compareSuites({
  builder:suite(builder), blind:suite(blind), run:history(run),
  // compareSuites already replays the unmodified recording for each side.
  variants:variants.filter(v => v.name !== 'original').map(({name, valid, wrap}) => ({
    name, valid, wrap:historyRun => history(wrap(single(historyRun))),
  })),
  normalize:rows => rows.map(observation), budget:{jobs:12, steps:12},
})
