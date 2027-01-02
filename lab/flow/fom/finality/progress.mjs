import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect, Schema as S } from 'effect'
import { Program } from '@kalfa/program'
import { handlerProgram } from '../engine.ts'
import { readScript } from '../script.ts'
import { deliveryProgress } from '../prompt/progress.mjs'
import { live } from '../prompt/live.mjs'

const row = S.Struct({first:S.String,second:S.String})
const unit = Program.make('Unit',{args:{},events:{tick:row},outputs:{},operations:{
  fetch:{input:row,success:row,error:S.Never},
}})
const event = {id:'tick-1',source:['unit','tick'],data:{first:'slow',second:'fast'}}
const root = mkdtempSync(join(tmpdir(),'progress-'))
const fresh = () => mkdtempSync(join(root,'job-'))
async function competing(final) {
  const mark = final ? '!' : ''
  const text = `from . use unit
unit as unit
events result${mark} { text }
on @unit#tick ( -> @unit:fetch -> { text: .first } -> #result${mark} )
on @unit#tick ( -> { text: .second } -> #result${mark} )`
  const plan = handlerProgram(readScript({text,path:'order.fab'}),{unit}).configure({})
  const dir = fresh(), attempts = []
  const host = {alias:'unit',notebook:'book', log:Effect.succeed({events:[event]}),async invoke(method) {
    attempts.push(method)
    return method === 'send' ? {kind:'unknown'} : {kind:'success',value:event.data}
  }}
  for (let i=0;i<3;i++) {
    const progress = deliveryProgress(dir,i>0,plan.emitted)
    const job = await Effect.runPromise(plan.launch(() => Effect.succeed(host),progress))
    if (i) await progress.check(job.hosts)
    const status = await job.handle(event,{...progress,mapped(){}})
    assert.equal(status,final || i ? 'done' : 'pending')
    const {events} = await Effect.runPromise(progress.stream('parent','child'))
    assert.deepEqual(events.map(e => e.data.text),final || !i ? ['fast'] : ['fast','slow'])
  }
  assert.deepEqual(attempts,final ? ['send'] : ['send','lookup'])
  const emission = {id:'saved',name:'result',final,data:{text:'bad'}}
  for (const [key,state] of [
    [['delivered','tick-1'],{kind:'done',emission}],
    [['tick-1',0],{kind:'waiting',emission}],
    [['tick-1',0],{kind:'done',emission:{...emission,id:42}}],
  ]) {
    writeFileSync(join(dir,'progress.json'),JSON.stringify([[JSON.stringify(key),state]]))
    assert.throws(() => deliveryProgress(dir,true,plan.emitted),/Invalid script event history/)
  }
}
async function watch() {
  const dir = fresh(), file = join(root,'watcher.fab')
  writeFileSync(file,`from . use watch
watch --path "./exports" as files
events seen! { path, change }
on @files#scanned -> #seen!`)
  let first
  for (const restart of [false,true]) await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const call = yield* live(dir,file)
    yield* Effect.promise(async () => {
      if (!restart) {
        assert.equal((await call({op:'line',text:'watcher as view'})).kind,'started')
        assert.equal((await call({op:'scan',path:'./exports/mix.wav'})).kind,'scan')
      }
      const read = await call({op:'history',text:'@view#seen'})
      assert.equal(read.events.length,1)
      assert.equal(read.events[0].data.path,'./exports/mix.wav')
      first ??= read
      assert.deepEqual(first,read)
      assert.match((await call({op:'scan',path:'./exports/mix2.wav'})).message,/ended/)
    })
  })))
}
try {
  await Promise.allSettled([competing(true),competing(false),watch()]).then(results => {
    const failures = results.filter(r => r.status === 'rejected').map(r => r.reason)
    if (failures.length) throw new AggregateError(failures)
  })
  console.log('Competing handlers, saved order, malformed events and Watch-only ending checked.')
} finally { rmSync(root,{recursive:true,force:true}) }
