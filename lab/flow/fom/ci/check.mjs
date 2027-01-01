import assert from 'node:assert/strict'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRepository } from './git.mjs'
import { run } from './subject.mjs'

const source = readFileSync(new URL('./ci.fab',import.meta.url),'utf8')

const push = (key, author, verdict) => ({op:'push', key, author, verdict})
const finish = key => ({op:'finish', key})
const a = push('A','human','passed'), b = push('B','agent','failed')
const aliases = source.replace('as repo','as origin').replaceAll('@repo','@origin')
  .replace('as ci','as tests').replaceAll('@ci','@tests')

// Observe real subprocess exits separately from what the host records.
const exits = []
function observe({process:child}) {
  child.once('exit', code => {
    if (child.spawnfile === process.execPath && child.spawnargs.includes('--test')) exits.push(code)
  })
}
subscribe('child_process', observe)
try {
  for (const text of [source, '\n' + aliases]) {
    const broken = text.replace(':report',':missing')
    const lines = broken.split('\n')
    const index = lines.findIndex(line => line.includes(':missing'))
    await assert.rejects(run([a,finish('A')], broken), error => {
      assert.equal(error.diagnostic.declared.code, 'fabsh/missing-operation')
      const {path,line,column} = error.diagnostic.fields.location
      assert.deepEqual({path,line,column}, {path:'ci.fab',line:index+1,column:lines[index].indexOf('@')+1})
      return true
    })
    assert.deepEqual(exits, [])
  }

  // Hold the history fixed; the same author can push twice or hand off to another.
  for (const author of ['human','agent']) {
    exits.length = 0
    const [first, second, late, done, reopened] = await run([
      a, {...b,author}, finish('A'), finish('B'), {op:'reopen'},
    ], aliases)
    assert.deepEqual(exits, [0,1])
    const A = first.pushes[0].sha, B = second.pushes[1].sha
    assert.notEqual(A,B)
    assert.deepEqual(second.pushes, [{key:'A',author:'human',sha:A},{key:'B',author,sha:B}])
    assert.deepEqual(second.runs, [{commit:A,tested:A,exit:0},{commit:B,tested:B,exit:1}])
    assert.deepEqual(second.current, {commit:B,verdict:'pending',evidence:null})
    assert.deepEqual(late.current, second.current)
    assert.deepEqual(late.reports, [{commit:A,verdict:'passed',evidence:'check A passed'}])
    const failure = {commit:B,verdict:'failed',evidence:'check B failed: expected 375 cents, got 128'}
    assert.deepEqual(done.reports, [...late.reports, failure])
    assert.deepEqual(done.current, failure)
    assert.deepEqual(reopened, done)
  }

  // Both original suites missed a late pass overwriting an already failed B.
  // Equal verdicts can hide the same bug if we don't check whose evidence won.
  for (const verdict of ['failed','passed']) {
    exits.length = 0
    const [first, second, done, late, reopened] = await run([
      a, {...b,verdict}, finish('B'), finish('A'), {op:'reopen'},
    ])
    const A = first.pushes[0].sha, B = second.pushes[1].sha
    const evidence = verdict === 'passed' ? 'check B passed' : 'check B failed: expected 375 cents, got 128'
    assert.deepEqual(exits,[0,verdict === 'passed' ? 0 : 1])
    assert.deepEqual(done.current,{commit:B,verdict,evidence})
    assert.deepEqual(late.current,done.current)
    assert.deepEqual(late.reports,[done.current,{commit:A,verdict:'passed',evidence:'check A passed'}])
    assert.deepEqual(reopened,late)
  }

  // Delete just the report from the file. Running the test still works, but
  // nothing should paint a PR green behind the author's back.
  const [, unreported] = await run([a,finish('A')],source.replace('  -> @repo:report',''))
  assert.equal(unreported.runs.length,1)
  assert.equal(unreported.current.verdict,'pending')
  assert.deepEqual(unreported.reports,[])

  // The host starts each test before the next push. Separately force HEAD
  // ahead of the requested snapshot before starting the first test.
  exits.length = 0
  const dir = mkdtempSync(join(tmpdir(),'ci-snapshot-'))
  try {
    const git = createRepository(dir)
    const A = git.push(a).sha, B = git.push(b).sha
    assert.notEqual(A,B)
    assert.deepEqual(await git.check(A), {tested:A,exit:0,evidence:'check A passed'})
    assert.deepEqual(await git.check(B), {tested:B,exit:1,evidence:'check B failed: expected 375 cents, got 128'})
    assert.deepEqual(exits, [0,1])
  } finally { rmSync(dir,{recursive:true,force:true}) }
} finally { unsubscribe('child_process', observe) }
console.log('Rejected missing final calls before tests; renamed solo and collaborative runs kept B current; checked A after pushing B')
