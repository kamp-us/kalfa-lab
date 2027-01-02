import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'
import { live } from '../prompt/live.mjs'
import { log } from '../composition/programs.mjs'
import { run } from './subject.mjs'

const submit = id => `@desk:submit --id ${id} --url local/${id} --revision rev-${id} --body "Check ${id}"`
const success = {kind:'success',value:true}
// Both frozen histories picked src. Keep the caller and settings fixed,
// then change only the call site. Repeat after restoring each job.
const scopes = {night:'src',day:'docs'}
for (const [target,settings] of [['day',scopes],['night',scopes],['night',{night:'docs',day:'src'}]]) {
  const [first,reopen,rejected,next,answers] = await run({alias:'desk',scopes:settings,target,
    steps:[{call:submit(41)},'restart',{call:submit(42).replace('Check 42','')},{call:submit(42)},'answers']})
  assert.deepEqual(first.reply,success)
  assert.deepEqual(reopen,{...first,reply:null})
  assert.equal(rejected.reply.kind,'error')
  assert.deepEqual(rejected,{...first,reply:rejected.reply})
  assert.deepEqual(next.reply,success)
  assert.deepEqual(answers.checks,[41,42].map(id => ({child:target,input:{revision:`rev-${id}`,
    problem:`Check ${id}`,intent:'fix',scope:settings[target],repository:'ink'}})))
  assert.deepEqual(answers.attempts.map(a => [a.child,a.method]),
    ['send','send','lookup','lookup'].map(method => [target,method]))
}

const root = mkdtempSync(join(tmpdir(),'nested-check-'))
const folder = 'examples/overnight/configured'
const original = process.env.FABSH_LAB_ROOT
cpSync(join(original,folder),join(root,folder),{recursive:true})
process.env.FABSH_LAB_ROOT = root
const path = join(root,folder,'review.fab'), child = join(root,folder,'overnight.fab')
const text = readFileSync(path,'utf8'), inner = readFileSync(child,'utf8')
const line = text => ({op:'line',text})
const start = line('review as desk')
const pair = text.replace('-> @night:receive',`-> @night:receive
  -> { id: $id, url: $url, revision: $revision, body: $body }
  -> @day:receive`)
const at = (dir,fn) => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const call = yield* live(dir,path)
  yield* Effect.promise(() => fn(call))
})))
async function verify(dir,alias,ids,scope) {
  const rows = await log(dir,`children/${alias}/instances/verifier`,{name:'Checks'})
  const applied = new Set(rows.filter(row => row._tag === 'applied').map(row => row.sourceId))
  const proposals = rows.filter(row => row._tag === 'message' && applied.has(row.id) && row.msg._tag === 'step_ok')
    .map(({msg:{cmd:{input}}}) => [input.revision,input.scope])
  assert.deepEqual(proposals,ids.map(id => [`rev-${id}`,scope]))
}
try {
  // Bad declarations and the second child's bad settings must fail before
  // opening either child. Don't accept the private address from the parent.
  const invalid = mkdtempSync(join(root,'reject-'))
  await at(invalid,async call => {
    for (const [file,reason] of [
      [text.replace('@night:receive','@night:recieve'),/review\.fab:7:6: Missing operation @night:recieve/],
      [text.replace('  -> @night:receive','\n\n      -> @night:recieve'),/review\.fab:9:10: Missing operation @night:recieve/],
      [text.replace('@night:receive','@pr:receive'),/review\.fab:7:6: Missing Program pr.*@night.*@day/],
      [text.replace('--scope docs','--scope ""'),/Invalid argument --scope/],
    ]) {
      writeFileSync(path,file)
      const refusal = await call(start).catch(error => ({kind:'error',message:error.message}))
      assert.equal(refusal.kind,'error')
      assert.match(refusal.message,reason)
      for (const file of ['children','job.json','calls.json']) assert.ok(!existsSync(join(invalid,file)))
    }
  })
  writeFileSync(path,text)
  writeFileSync(child,inner.replace('@pr:receive','@pir:receive'))
  await at(invalid,async call => {
    const refusal = await call(start)
    assert.match(refusal.message,/overnight\.fab:9:20: Missing Program pir.*@pr/)
    assert.ok(!existsSync(join(invalid,'children')))
  })
  writeFileSync(child,inner)
  writeFileSync(path,pair)
  const dir = mkdtempSync(join(root,'pair-'))
  await at(dir,async call => {
    assert.equal((await call(start)).kind,'started')
    assert.deepEqual(await call(line(submit(41))),success)
    for (const alias of Object.keys(scopes)) await verify(dir,alias,[41],scopes[alias])
  })
  // The old script, not the newly offered file, still owns this job.
  writeFileSync(path,text)
  await at(dir,async call => {
    assert.deepEqual((await call({op:'answers',all:true})).map(a => a.reply),[success])
    assert.deepEqual(await call(line(submit(42))),success)
    for (const alias of Object.keys(scopes)) await verify(dir,alias,[41,42],scopes[alias])
  })
  writeFileSync(child,inner.replace('-> @verifier:verify','-> @verifier:verify  '))
  await assert.rejects(at(dir,assert.fail),/script changed/)
  writeFileSync(child,inner)
  const tool = join(dir,'children/day/children/repair/instances/tool')
  renameSync(tool,tool+'-old')
  await assert.rejects(at(dir,() => assert.fail('Lost Patcher accepted')),/Missing history/)
  renameSync(tool,tool+'-new')
  renameSync(tool+'-old',tool)
  await at(dir,async call => assert.equal((await call({op:'answers',all:true})).length,2))
  const missing = join(dir,'children/day/instances/pr')
  renameSync(missing,missing+'-old')
  await assert.rejects(at(dir,assert.fail),/Missing history/)
  console.log('Crossed destinations, two active private handlers, moved diagnostics, changed child and missing recipient checked.')
} finally {
  process.env.FABSH_LAB_ROOT = original
  rmSync(root,{recursive:true,force:true})
}
