// Additional controls after the frozen comparison. All changes are made in
// disposable siblings of the packed two-routes folder, including the workers.
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { record } from './subject.mjs'

const text = readFileSync('remind.fab','utf8')
const first = text.indexOf('on @files#scanned')
const next = text.indexOf('on @files#scanned',first+1)
assert.ok(first > 0 && next > first)
const reverse = text.slice(0,first)+text.slice(next).trimEnd()+'\n\n'+text.slice(first,next).trimEnd()+'\n'
const path = './exports/mix.wav'
const changes = ['aaa','aaG','x'.repeat(184)]
const events = changes.map(change => ({path,change}))
const notes = [path+': kick','./exports/other.wav: do not publish',path+': bass']
const scan = (index,cut) => ({op:'scan',...events[index],cut})
const restart={op:'restart'}, inspect={op:'inspect'}
function request(source,cut) {
  return {source,start:'remind with { book: @mine } as today',notes,steps:[
    {op:'offline'},scan(0),scan(1,cut),restart,restart,inspect,{op:'archive',id:7},
    {op:'online'},restart,scan(2),restart,
  ]}
}
function commits(log) {
  const applied=new Set(log.filter(row=>row._tag==='applied').map(row=>row.sourceId))
  return log.filter(r=>applied.has(r.id)&&r.msg?._tag==='step_ok').map(r=>r.msg)
}
function verify({snapshots:rows,raw},cut) {
  const atCut=rows[2]
  assert.equal(atCut.exit,cut==='answered'?74:cut==='done'?73:null)
  assert.deepEqual(atCut.pending,changes.slice(0,2))
  const expectedReports=events.map(event=>({...event,ids:[9]}))
  for (const [i,row] of rows.entries()) {
    const admitted = i===0?0:i===1?1:i<9?2:3
    const reviewed = i<7?0:i<9?2:3
    assert.deepEqual(row.audit,events.slice(0,admitted),'Audit durable entries')
    assert.deepEqual(row.auditSends,events.slice(0,admitted),'Audit submissions')
    assert.deepEqual(row.auditLookups,i>=3&&cut==='answered'?[events[1]]:[],'Audit lookups')
    assert.deepEqual(row.pending,changes.slice(reviewed,admitted),'waiting reviews')
    assert.deepEqual(row.public,expectedReports.slice(0,reviewed),'published reports')
    assert.equal(row.reads.length,reviewed)
    assert.deepEqual(row.inputs,events.slice(0,reviewed).map(scan=>({...scan,notes:[{id:8,text:notes[1]},{id:9,text:notes[2]}]})))
    assert.deepEqual(row.reviewSends,row.inputs)
  }
  const audit=commits(raw.audit),brief=commits(raw.brief),listener=commits(raw.listener)
  assert.deepEqual(audit.map(r=>r.cmd.input),events)
  assert.deepEqual(brief.map(r=>r.cmd.input),rows.at(-1).inputs)
  assert.deepEqual(listener.at(-1).value.writes['["inbox"]'],expectedReports,'committed listener state')
  assert.deepEqual(brief.flatMap(r=>r.value.events.map(e=>e.data)),expectedReports)
  for (const [name,ops] of [['audit',audit],['brief',brief]]) {
    const calls=raw.trace.filter(t=>t.kind==='invoked'&&t.value.notebook===raw[name][0].state.notebook).map(t=>t.value)
    const ids=ops.map(r=>r.cmd.id)
    assert.equal(new Set(ids).size,events.length)
    assert.deepEqual(calls.filter(t=>t.method==='client').map(t=>t.id),ids)
    assert.deepEqual(calls.filter(t=>t.method==='recover').map(t=>t.id),name==='audit'&&cut==='answered'?[ids[1]]:[])
  }
}
for(const cut of ['done','answered']) {
  const normal=await record(request(text,cut))
  const flipped=await record(request(reverse,cut))
  verify(normal,cut)
  verify(flipped,cut)
  assert.deepEqual(normal.snapshots,flipped.snapshots)
  console.log(cut,'same path, both orders, after second export:', JSON.stringify(normal.snapshots[2]))
}
const raw = readFileSync('runtime.mjs','utf8')
async function mutate(from,to,cut='answered') {
  assert.equal(raw.split(from).length,2)
  const dir=mkdtempSync(join(import.meta.dirname,'../route-test-'))
  try {
    for(const name of ['subject.mjs','plan.mjs']) copyFileSync(name,join(dir,name))
    writeFileSync(join(dir,'runtime.mjs'),raw.replace(from,to))
    const subject=await import(pathToFileURL(join(dir,'subject.mjs')))
    return await subject.record(request(text,cut))
  } finally {rmSync(dir,{recursive:true,force:true})}
}
function rejects(result,cut,expected) {
  assert.throws(()=>verify(result,cut),e=>e.code==='ERR_ASSERTION'&&e.message.startsWith(expected))
  console.log('caught '+expected)
}
async function hiddenCompletion() {
  // Without the second completion, the first restart sends a fresh request.
  const result=await mutate('load: key => structuredClone(checkpoints.get(key))',
    `load: key => alias===audit && occurrence.data.change==='aaG' && checkpoints.get(key)?.kind==='done' ? undefined : structuredClone(checkpoints.get(key))`,'done')
  const [,,before,after]=result.snapshots
  const original=events.slice(0,2), repeated=[...original,events[1]]
  for (const field of ['auditSends','audit']) {
    assert.deepEqual(before[field],original,field+' at cut')
    assert.deepEqual(after[field],repeated,field+' after restart')
  }
  rejects(result,'done','Audit durable entries')
  // Even if a cached reply hid the duplicate effect, reject the extra call.
  const snapshots=result.snapshots.with(3,{...after,audit:original})
  rejects({...result,snapshots},'done','Audit submissions')
}
// A shared wait blocks Audit only while Notes is offline. No crash is needed.
rejects(await mutate('for (const definition of definitions) {','for (const definition of definitions) { if (!client) break',null),null,'Audit durable entries')
await hiddenCompletion()
rejects(await mutate('listener.operations.receive(event.data)',"listener.operations.receive({...event.data,text:'private'})"),'answered','published reports')
verify(await mutate('api.operations[operation](input)','api.operations[operation](structuredClone(input))'),'answered')
console.log('accepted detached inputs')
