import assert from 'node:assert/strict'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { native, scripted } from '../checks.mjs'
import { run } from '../subject.mjs'
import { child } from './subject.mjs'

const caller = readFileSync(join(process.env.FABSH_LAB_ROOT,'examples/ci/ci.fab'),'utf8')
const checks = text => scripted({path:'checks.fab',text})
const push = key => ({op:'push',key,author:'agent',verdict:'passed'})
const finish = key => ({op:'finish',key})
const plan = [push('A'),finish('A'),{op:'reopen'},push('C'),finish('C'),
  {...push('B'),verdict:'failed'},finish('B')]

// Check the actual operation reply *before* the PR's decoder can drop extra
// properties. Compile against two test instances with identical declarations.
const pair = child.replace('node as node','node as east\nnode as west')
for (const alias of ['east','west']) {
  const impl = checks(pair.replace('@node:',`@${alias}:`))
  const replies = [], calls = []
  const tapped = {...impl, open(services,outer) {
    return impl.open(services,outer).pipe(Effect.map(send => async request => {
      const answer = await send(request)
      replies.push(structuredClone({input:request.input,answer}))
      return answer
    }))
  }}
  const states = await run(plan,caller,tapped,call => calls.push(call))
  const {pushes,reports} = states.at(-1)
  const expected = pushes.map(({sha,key}) => key === 'B'
    ? {commit:sha,verdict:'failed',evidence:'check B failed: expected 375 cents, got 128'}
    : {commit:sha,verdict:'passed',evidence:`check ${key} passed`})
  assert.deepEqual(reports,expected)
  assert.deepEqual(replies,expected.map(value => ({input:{commit:value.commit},answer:{kind:'success',value}})))
  assert.deepEqual(calls,pushes.flatMap(({sha:commit}) => [
    {alias:'git',operation:'checkout',commit},{alias,operation:'test',commit},
  ]))
  assert.deepEqual(states[1],states[2])
}

// A caller and its dependency can agree on a different name. The host
// must not reimpose the old spelling after successfully linking both files.
const renamed = checks(child.replace('operations run','operations\nverify')
  .replace('as node','as node-2').replace('@node:', '@node-2:'))
const changed = []
const [pending,done] = await run([push('A'),finish('A')],caller.replace('@ci:run','@ci:verify'),renamed,
  call => changed.push(call))
assert.equal(pending.current.verdict,'pending')
assert.equal(done.current.verdict,'passed')
assert.equal(changed[1].alias,'node-2')
await assert.rejects(run(plan,caller,renamed),error => {
  assert.equal(error.diagnostic.declared.code,'fabsh/missing-operation')
  assert.equal(error.diagnostic.fields.hint,'Available calls: @ci:verify')
  return true
})

// Identical public operations, no native declaration borrowed for a broken body.
assert.deepEqual(checks(child).declarations.checks.operations,native.declarations.checks.operations)
let processes = 0
const count = () => processes++
subscribe('child_process', count)
try {
  const short = checks(child.replace('  -> @node:test\n',''))
  for (const [text,line,column] of [[caller,9,6],[caller.replace('  -> @repo:report','\n     -> @repo:report'),10,9]]) {
    await assert.rejects(run(plan,text,short), error => {
      const {declared,fields} = error.diagnostic
      assert.equal(declared.code,'fabsh/wrong-input')
      assert.deepEqual(fields.location,{_tag:'repo',path:'ci.fab',line,column})
      assert.equal(fields.hint,'The previous step supplies { commit, directory }. @repo:report needs { commit, verdict, evidence }.')
      return true
    })
  }
  assert.equal(processes,0)
} finally { unsubscribe('child_process',count) }
console.log('Switched between two Node instances; checked raw replies before decoding; reloaded before push C.')
