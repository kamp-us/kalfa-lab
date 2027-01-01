// Parent follow-up after the independent review. Run in the packed copy only.
import assert from 'node:assert/strict'
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {observe} from './subject.mjs'
import {evidence, sharedSnapshot} from './evidence.mjs'
import {check as builder} from './builder.mjs'
import {check as blind} from './blind.mjs'

const ordinary = `events received { commentId }
on @pr#commented
  -> { commentId: .id }
  -> #received`
const final = ordinary.replaceAll('received','received!')
const restart = {op:'restart'}, inspect = {op:'inspect'}
const comment = (id,cut) => ({op:'comment',id,body:'same private text',cut})
const ping = id => ({op:'parent',id})
const event = commentId => ({name:'received',data:{commentId}})
const sequence = (source,cut) => ({source,steps:[ping('before'),comment('41',cut),restart,restart,comment('42'),ping('after'),inspect]})
const race = (first,second,cut) => ({source:final,steps:[{op:'race',first,second,cut},restart,restart,comment('43'),ping('after'),inspect]})

for (const source of [ordinary,final]) {
  const input=sequence(source,'audited')
  const rows=await observe(input)
  evidence(input,rows)
  const expected=source===ordinary?['41','42']:['41']
  const last=rows.at(-1).snapshot
  assert.deepEqual(last.handled,expected)
  assert.deepEqual(last.audit,expected.map(event))
  assert.deepEqual(last.parent,['before','after'])
  assert.equal(rows[1].snapshot.exit,72)
  console.log(JSON.stringify({script:source.split('\n')[0],last,attempts:rows.at(-1).trace.filter(t=>t.invocation)}))
}
for (const cut of ['saved','audited']) {
  for(const [first,second] of [['41','42'],['42','41']]) {
    const request=race(first,second,cut)
    const rows=await observe(request)
    evidence(request,rows)
    for(const [i,{snapshot:s}] of rows.entries()) {
      assert.deepEqual(s.handled,[first])
      assert.deepEqual(s.events,[event(first)])
      assert.deepEqual(s.ending,event(first))
      assert.deepEqual(s.audit,i===0&&cut==='saved'?[]:[event(first)])
      assert.deepEqual(s.parent,i>=4?['after']:[])
      assert.equal(s.exit,i===0?(cut==='saved'?71:72):null)
    }
    console.log('race',first,second,cut,'audit counts',rows.map(r=>r.snapshot.audit.length).join(','))
  }
}

// Confirm the reviewer's predicted miss against both frozen suites, then break
// the same shortcut with a fixed pair, reversed at one fixed interruption.
const chooseById = run => async input => run({...input, steps:input.steps.map(step=>{
  if(step.op!=='race') return step
  const ids=[step.first,step.second].sort()
  if(!step.cut) ids.reverse()
  return {...step,first:ids[0],second:ids[1]}
})})
for(const check of [builder,blind]) await check(chooseById(async input=>(await observe(input)).map(r=>r.snapshot)))
const wrong=await chooseById(observe)(race('42','41','saved'))
assert.deepEqual(wrong[0].snapshot.ending,event('41'))
assert.throws(()=>evidence(race('42','41','saved'),wrong),{code:'ERR_ASSERTION'})
console.log('ID shortcut: both original suites missed; reversed order caught it')

// Each disposable sibling has its own worker, so abrupt exits use the mutant too.
const raw=readFileSync('subject.mjs','utf8')
async function challenge(name, before, after, request, check) {
  assert.equal(raw.split(before).length,2,name)
  const dir=mkdtempSync(join(import.meta.dirname,'../ending-test-'))
  try {
    copyFileSync('worker.mjs',join(dir,'worker.mjs'))
    const file=join(dir,'subject.mjs')
    writeFileSync(file,raw.replace(before,after))
    const modified=await import(pathToFileURL(file))
    const rows=await modified.observe(request)
    check(rows,request)
    console.log(name,'confirmed')
  } finally {rmSync(dir,{recursive:true,force:true})}
}
const send='await deliver(dir, audit, invocation, event)'
const saved=sequence(final,'saved'), audited=sequence(final,'audited')
await challenge('unnecessary duplicate attempt',send,`${send}; ${send}`,saved,(rows,input)=>{
  assert.deepEqual(rows.at(-1).snapshot.audit,[event('41')])
  assert.throws(()=>evidence(input,rows),/dispatch count/)
})
await challenge('lost final delivery',"case 'restart': await flush(dir, audit); break", "case 'restart': break",saved,(rows,input)=>{
  assert.deepEqual(rows.at(-1).snapshot.audit,[])
  assert.throws(()=>evidence(input,rows),/dispatch count/)
})
await challenge('fresh identity duplicates a committed final','`received:${state.confirmed}`','crypto.randomUUID()',audited,(rows,input)=>{
  assert.deepEqual(rows[2].snapshot.audit,[event('41'),event('41')])
  assert.throws(()=>evidence(input,rows),/retry identity/)
})
await challenge('only the listener gets the wrong field',send,"await deliver(dir,audit,invocation,{...event,data:{commentId:'42'}})",saved,(rows,input)=>{
  assert.deepEqual(rows[2].snapshot.events,[event('41')])
  assert.deepEqual(rows[2].snapshot.audit,[event('42')])
  assert.throws(()=>evidence(input,rows),{code:'ERR_ASSERTION'})
})
await challenge('admit after final','if (state.ending) return false','if (false) return false',saved,(rows,input)=>{
  assert.deepEqual(rows.at(-1).snapshot.handled,['41','42'])
  assert.throws(()=>evidence(input,rows),{code:'ERR_ASSERTION'})
})
await challenge('stop ordinary too','if (script.final) state.ending = event','state.ending = event',sequence(ordinary,'saved'),(rows,input)=>{
  assert.deepEqual(rows.at(-1).snapshot.handled,['41'])
  assert.throws(()=>evidence(input,rows),{code:'ERR_ASSERTION'})
})
await challenge('take the first offered candidate','ready.reverse()', 'ready',race('42','41','saved'),(rows,input)=>{
  assert.deepEqual(rows[0].snapshot.ending,event('41'))
  assert.throws(()=>evidence(input,rows),{code:'ERR_ASSERTION'})
})
await challenge('block parent after final',"case 'parent': await", "case 'parent': if (load(dir).ending) break; await",saved,(rows,input)=>{
  assert.deepEqual(rows.at(-1).snapshot.parent,['before'])
  assert.throws(()=>evidence(input,rows),/every independent ping/)
})
await challenge('detached payload',send,'await deliver(dir,audit,invocation,structuredClone(event))',saved,(rows,input)=>{
  evidence(input,rows)
  const frames=rows.map(r=>r.snapshot)
  assert.equal(sharedSnapshot(frames),false)
  const prior=structuredClone(frames)
  frames[3].audit[0].data=frames[2].audit[0].data
  assert.deepEqual(frames,prior)
  assert.equal(sharedSnapshot(frames),true)
})
