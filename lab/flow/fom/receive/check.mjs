import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'
import { live } from '../prompt/live.mjs'
import { log } from '../composition/programs.mjs'
import { run } from './subject.mjs'

// Keep the public alias fixed and move only the destination. Check private
// operations with arguments that would actually succeed if exposed.
for (const [alias,target] of [['night','desk'],['day','pr']]) {
  const input = {id:'41',url:'local/41',revision:'rev-41',body:'Check this'}
  const call = `@${alias}:receive --id 41 --url local/41 --revision rev-41 --body "Check this"`
  const [before,hidden,first,restart,second,answers] = await run({alias,target,steps:[
    {call:`@${target}:flag --commentId 41 --reason test`},
    {call:`@${alias}:flag --commentId 41 --reason test`},
    {call}, 'restart', {call}, 'answers',
  ]})
  for (const denied of [before,hidden]) {
    assert.equal(denied.reply.kind,'error')
    assert.deepEqual(denied.attempts,[])
    assert.deepEqual(denied.events,[])
  }
  assert.deepEqual(first.events,[{alias:target,input}])
  assert.deepEqual(first.atGate,{reply:{kind:'success',value:true},completed:0})
  assert.deepEqual(restart.events,first.events)
  assert.equal(second.atGate.completed,1)
  assert.deepEqual(second.events,[...first.events,...first.events])
  assert.deepEqual(answers.attempts.map(a => [a.method,a.alias]),
    ['send','send','lookup','lookup'].map(method => [method,target]))
  assert.equal(new Set(answers.reply.map(r => r.request)).size,2)
}

// Feedback always says true. A public alias for Watch must also preserve
// false, including on lookup, without inventing a scan or starting Audit.
const root = mkdtempSync(join(tmpdir(),'forward-watch-'))
const file = join(root,'inspect.fab')
const source = `from . use watch, audit
watch --path "./renders" as left
watch --path "./exports" as right
audit as ledger
operations check @right:scan
on @right#scanned -> @ledger:record`
const visit = body => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const submit = yield* live(root,file)
  yield* Effect.promise(() => body(text => submit({op:'line',text}), () => submit({op:'answers',all:true})))
})))
const inputs = async alias => (await log(root,`instances/${alias}`,{name:alias==='ledger'?'Audit':'Watch'}))
  .filter(r => r.msg?._tag === 'call').map(r => r.msg.input)
try {
  writeFileSync(file,source)
  const wrong = {path:'./renders/song',change:'A'}, right = {path:'./exports/song',change:'B'}
  const command = ({path,change}) => `@files:check --path "${path}" --change ${change}`
  await visit(async line => {
    const blocked = join(root,'job.json.next')
    mkdirSync(blocked)
    await assert.rejects(line('inspect as files'),{code:'EISDIR'})
    assert.equal(existsSync(join(root,'job.json')),false)
    assert.equal((await line(command(right))).kind,'error')
    assert.equal(existsSync(join(root,'calls.json')),false)
    rmdirSync(blocked)
    assert.equal((await line('inspect as files')).kind,'started')
    assert.equal((await line(command(right).replace(':check',':scan'))).kind,'error')
    assert.deepEqual(await line(command(wrong)),{kind:'success',value:false})
    assert.deepEqual(await inputs('ledger'),[])
    assert.deepEqual(await inputs('right'),[wrong])
    assert.deepEqual(await line(command(right)),{kind:'success',value:true})
    assert.deepEqual(await inputs('ledger'),[right])
  })
  writeFileSync(file,source.replace('@right:scan','@left:scan'))
  await visit(async (line,answers) => {
    assert.deepEqual((await answers()).map(r => [r.operation,r.reply.value]),[['check',false],['check',true]])
    assert.deepEqual(await line(command(wrong)),{kind:'success',value:false})
    assert.deepEqual(await inputs('right'),[wrong,right,wrong])
    assert.deepEqual(await inputs('left'),[])
    assert.deepEqual(await inputs('ledger'),[right])
  })
  assert.equal(JSON.parse(readFileSync(join(root,'calls.json'))).length,3)
} finally { rmSync(root,{recursive:true,force:true}) }
console.log('Crossed aliases, private calls refused, named Watch replies false then true, original recipient after restart.')
