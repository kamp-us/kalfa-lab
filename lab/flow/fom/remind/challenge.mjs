// Follow-ups to the frozen suites. Use a separate copy for each live fault.
import assert from 'node:assert/strict'
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {record} from './subject.mjs'

const source = readFileSync('remind.fab','utf8')
const path='./exports/mix.wav'
const scan=(change,cut)=>({op:'scan',path,change,cut})
const restart={op:'restart'}, inspect={op:'inspect'}
const archive=(book,id)=>({op:'archive',book,id})
const add=(book,text)=>({op:'add',book,text})
const lines = name => [`${path}: ${name} kick`, `./exports/other.wav: ${name} private`, `${path}: ${name} bass`]
const books = {mine:lines('mine'),can:lines('can')}
const job=(book,steps,data=books)=>({source,start:`remind with { book: @${book} } as today`,books:data,steps})
const committed = log => {
  const ids=new Set(log.filter(row=>row._tag==='applied').map(row=>row.sourceId))
  return log.filter(row=>ids.has(row.id)&&row.msg?._tag==='step_ok').map(row=>row.msg)
}
function verify({snapshots,raw},book) {
  const last=snapshots.at(-1)
  const all=kind=>raw.trace.filter(t=>t.kind===kind).map(t=>t.value)
  const notebook=raw[book][0].state.notebook
  for(const open of all('open')) assert.deepEqual(open,{name:book,notebook},'wrong book')
  assert.deepEqual(all('output'),last.reads.map(({notes})=>({name:book,notebook,notes})),'actual reads')
  const requests=raw.trace.filter(t=>['lookup','send'].includes(t.kind))
  assert.deepEqual(all('invoked'),requests.map(({kind,value:{id,input}})=>({
    id,input,method:kind==='lookup'?'recover':'client',
  })),'actual Brief method')
  assert.deepEqual(all('waiting').map(x=>x.request),all('send'))
  assert.equal(new Set(all('send').map(req=>req.id)).size,last.saved.length)
  for(const lookup of all('lookup')) assert.deepEqual(lookup,all('send').find(s=>s.id===lookup.id))
  const reviews=committed(raw.brief)
  assert.deepEqual(reviews.map(row=>row.cmd.input),last.inputs,'committed input')
  assert.deepEqual(reviews.map(row=>row.cmd.id),all('send').map(r=>r.id))
  assert.deepEqual(reviews.map(row=>row.value.reply),last.replies,'committed replies')
  assert.deepEqual(reviews.flatMap(row=>row.value.events),last.reports.map(data=>({_tag:'event',name:'reported',data})))
  const received=committed(raw.listener)
  assert.deepEqual(received.map(row=>row.cmd.input),last.public,'committed listener calls')
  assert.deepEqual(received.at(-1)?.value.writes['["inbox"]']??[],last.public,'durable inbox')
  assert.ok(all('attach').every(a=>a.receiver===raw.brief[0].state.notebook))
  assert.equal(new Set(all('attach').map(a=>a.pid)).size,all('attach').length)
}
const packets=(texts,ids)=>ids.map(id=>({id,text:texts[id-7]}))
async function interrupted(subject,book,cut) {
  const scenario=job(book,[inspect,scan('c1',cut),archive(book,7),restart,restart,scan('c2'),restart])
  const result=await subject(scenario)
  verify(result,book)
  const {snapshots:rows}=result
  const [,crash,,reopen,again,,last]=rows
  assert.equal(crash.exit,cut==='mapped'?71:72)
  assert.deepEqual(crash.pending,['c1'])
  assert.deepEqual(crash.public,[])
  assert.deepEqual(crash.replies,[])
  assert.equal(crash.inputs.length,cut==='mapped'?0:1)
  assert.deepEqual(reopen,again)
  const ids=cut==='answered'?[7,9]:[9]
  assert.deepEqual(reopen.replies,[{path,change:'c1',notes:packets(books[book],ids)}])
  assert.deepEqual(last.public,[{path,change:'c1',ids},{path,change:'c2',ids:[9]}])
  assert.deepEqual(last.inputs[0].notes,packets(books[book],cut==='answered'?[7,8,9]:[8,9]))
  assert.deepEqual(last.inputs[1].notes,packets(books[book],[8,9]))
  assert.equal(last.reads.length,cut==='answered'?2:3)
  assert.equal(last.sends.length,2)
  assert.equal(last.lookups.length,cut==='answered'?1:0)
  return {book,cut,reads:last.reads.length,sends:last.sends.length,lookups:last.lookups.length,reports:last.public.map(e=>e.ids)}
}
for (const book of ['mine','can']) {
  for(const cut of ['answered','mapped']) console.log(JSON.stringify(await interrupted(record,book,cut)))
  // Identical initial rows. Only an external edit while the job is dead distinguishes the two.
  const same={mine:lines('Monday'),can:lines('Monday')}
  const after=await record(job(book,[scan('one','mapped'),archive(book,8),add(book,'./other: updated'),restart,restart],same))
  verify(after,book)
  const last=after.snapshots.at(-1)
  assert.deepEqual(last.public,[{path,change:'one',ids:[7,9]}])
  assert.deepEqual(last.inputs[0].notes,[...packets(same[book],[7,9]),{id:10,text:'./other: updated'}])
}
const warm=job('mine',[scan('first'),archive('mine',7),{op:'offline'},scan('z9'),scan('a1'),restart,inspect,{op:'online'},restart],{mine:[path+': active'],can:[]})
async function offline(subject) {
  const result=await subject(warm)
  const rows=result.snapshots
  for(const i of [4,5,6]) {
    assert.deepEqual(rows[i].pending,['z9','a1'],'waiting scans')
    assert.equal(rows[i].sends.length,1)
    assert.equal(rows[i].reads.length,1)
  }
  assert.deepEqual(rows[7],rows[8])
  assert.deepEqual(rows[7].inputs.slice(1),['z9','a1'].map(change=>({path,change,notes:[]})))
  verify(result,'mine')
}
await offline(record)
const keys=['aaa','aaG','a'.repeat(184),'constructor','toString']
const distinct=await record(job('can',keys.flatMap(id=>[scan(id),restart])))
verify(distinct,'can')
assert.deepEqual(distinct.snapshots.at(-1).public.map(e=>e.change),keys)
console.log('Two pending scans after a prior success, same IDs in different books, case and long IDs passed')

async function mutate(from,to,test,expected) {
  const runtime=readFileSync('runtime.mjs','utf8')
  assert.equal(runtime.split(from).length,2)
  const copy=mkdtempSync(join(import.meta.dirname,'../remind-test-'))
  try {
    for(const name of ['subject.mjs','plan.mjs']) copyFileSync(name,join(copy,name))
    writeFileSync(join(copy,'runtime.mjs'),runtime.replace(from,to))
    const {record:alternative}=await import(pathToFileURL(join(copy,'subject.mjs')))
    if(expected) await assert.rejects(test(alternative),e=>e.code==='ERR_ASSERTION' && e.message.startsWith(expected))
    else await test(alternative)
    console.log(expected?'caught: '+expected:'accepted: detached request')
  } finally {rmSync(copy,{recursive:true,force:true})}
}
const recovery=subject=>interrupted(subject,'can','answered')
await mutate("brief.recover({_tag:'OutcomeUnknown', notebook, id})",'brief.client(id)',recovery,'actual Brief method')
await mutate('yield* inbox.update(all => [...all, event])','yield* inbox.update(all => all)',recovery,'durable inbox')
await mutate('const notes = await Effect.runPromise(client.outputs[name])','await Effect.runPromise(client.outputs[name]); const notes = await Effect.runPromise(client.outputs[name])',recovery,'actual reads')
await mutate('if (!client) return undefined',"if (!client) return records(dir).filter(x=>x.kind==='read').at(-1)?.value.notes",offline,'waiting scans')
await mutate('notebook(dir, selected).pipe',"notebook(dir, 'mine').pipe",recovery,'wrong book')
await mutate('recipient.operations[operation](input)','recipient.operations[operation](structuredClone(input))',recovery)
