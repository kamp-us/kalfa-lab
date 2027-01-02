import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { record } from './subject.mjs'
import { plan } from './plan.mjs'

const single = readFileSync('../remind/remind.fab','utf8')
const paired = readFileSync('../two-routes/remind.fab','utf8')
const start = 'remind with { book: @can } as today'
const path = './exports/mix.wav'
// The first public result cannot distinguish these notebooks. Inspect the
// original reads and actual inputs, then change just one notebook offline.
const lines = owner => [`${path}: ${owner}`, `./exports/other.wav: ${owner}`, `${path}: later`]
const books = {mine:lines('mine'), can:lines('can')}
const scan = (change,cut) => ({op:'scan',path,change,cut})
const restart = {op:'restart'}
const steps = [scan('first'), {op:'offline'}, scan('aaa'), scan('aaG'), restart, restart,
  {op:'archive', book:'can', id:7}, {op:'online'}, scan('fresh')]

async function example(source, caller, book, audit) {
  const {snapshots,raw} = await record({source,start:caller,books,steps})
  const [first,,,offline,once,twice,edited,online,last] = snapshots
  assert.deepEqual(first.public, [{path,change:'first',ids:[7,9]}])
  assert.deepEqual(offline.pending, ['aaa','aaG'])
  assert.deepEqual(offline.inputs, first.inputs)
  assert.deepEqual(offline.audit, audit ? ['first','aaa','aaG'].map(change => ({path,change})) : [])
  for (const row of [once,twice,edited]) assert.deepEqual(row,offline)
  assert.deepEqual(online.pending, [])
  const ids = book === 'can' ? [9] : [7,9]
  assert.deepEqual(last.public.map(event => event.ids), [[7,9],ids,ids,ids])
  const host = raw[book][0].state.notebook
  assert.notEqual(raw.mine[0].state.notebook, raw.can[0].state.notebook)
  const outputs = raw.trace.filter(t => t.kind === 'output').map(t => t.value)
  const submitted = raw.brief.filter(r => r.msg?._tag === 'call').map(r => r.msg.input)
  assert.equal(outputs.length,4)
  assert.deepEqual(submitted,last.inputs)
  for (const [i,change] of ['first','aaa','aaG','fresh'].entries()) {
    const notes = books[book].map((text,n) => ({id:7+n,text})).slice(i && book === 'can' ? 1 : 0)
    assert.deepEqual(outputs[i],{name:book,notebook:host,notes})
    assert.deepEqual(submitted[i],{path,change,notes})
  }
  assert.deepEqual(last.auditSends,last.audit)
  assert.deepEqual(last.auditLookups,[])
  assert.equal(last.audit.length,audit ? 4 : 0)
  assert.equal(raw.audit.length > 0,audit)
  return snapshots.map(({audit,auditSends,auditLookups,...rest}) => rest)
}
for (const book of ['mine','can']) {
  const caller = start.replace('@can','@'+book)
  const before = await example(single,caller,book,false)
  const after = await example(paired,caller,book,true)
  assert.deepEqual(after,before,'adding Audit changed a Brief observation')
  console.log(`@${book}: same four Brief calls with or without Audit, including two held through restart`)
}

// A repeated availability signal is not a second connection. In particular,
// a process restarted offline never opened a handle it could close.
for (const source of [single, paired]) {
  const audit = source === paired
  const {snapshots,raw} = await record({source,start,books,steps:[
    {op:'offline'}, scan('repeat',audit ? 'audit-answered' : undefined), restart,
    {op:'offline'}, {op:'online'}, {op:'online'}, scan('next'),
  ]})
  assert.deepEqual(snapshots[3],snapshots[2])
  assert.deepEqual(snapshots[5],snapshots[4])
  assert.deepEqual(snapshots[6].public.map(row => row.change), ['repeat','next'])
  assert.deepEqual(snapshots[6].auditLookups, audit ? [{path,change:'repeat'}] : [])
  assert.equal(raw.trace.filter(t => t.kind === 'open').length,2)
}
console.log('repeated offline after restart and repeated online did not reopen, resubmit or lose work')

// A broken second handler must fail before the host reads either notebook.
const unopened = {get mine(){ assert.fail('read mine') }, get can(){ assert.fail('read can') }}
const invalid = paired.replace('@log:record','@log:review')
for (const text of [invalid, '\r\n' + invalid.replaceAll('\n','\r\n')]) {
  const lines = text.split('\n')
  const index = lines.findIndex(line => line.includes('@log:review'))
  await assert.rejects(record({source:text,start,books:unopened,steps}), error => {
    assert.equal(error.diagnostic.declared.code,'remind/unknown-operation')
    assert.deepEqual(error.diagnostic.fields.location,{_tag:'repo',path:'remind.fab',line:index+1,column:lines[index].indexOf('@log:review')+1})
    return true
  })
}
// A real event from a different Program is not consent to publish Brief's reports.
for (const script of [single,paired]) {
  for (const [prefix,name,binding] of [['','scanned','files'], ['\n  ','saved','book']]) {
    const source = script.replace('events reported @report#reported', `${prefix}events ${name} @${binding}#${name}`)
    const lines = source.split('\n')
    const line = lines.findIndex(s => s.includes(`events ${name}`))
    await assert.rejects(record({source,start,books:unopened,steps}), error => {
      assert.equal(error.diagnostic.declared.code,'remind/unsupported-export')
      assert.deepEqual(error.diagnostic.fields.location,
        {_tag:'repo',path:'remind.fab',line:line+1,column:lines[line].indexOf('@')+1})
      return true
    })
  }
}
assert.throws(() => plan(paired.replace('audit as log','audit as report'),start,unopened), /Duplicate start report/)
assert.throws(() => plan(paired + 'garbage',start,unopened), error => {
  assert.equal(error.diagnostic.declared.code,'fabsh/invalid-script')
  assert.equal(error.diagnostic.fields.location.line,paired.split('\n').length)
  assert.match(error.diagnostic.fields.hint,/before operations, events/)
  return true
})
const renamed = paired.replaceAll('@book','@journal').replace('watch, brief, audit','audit, brief, watch')
  .replace('brief as report\naudit as log','audit as log\nbrief as report')
await example(renamed,start.replace('book:', 'journal:'),'can',true)
console.log('moved diagnostic, duplicate name, trailing text, renamed notebook and reordered starts passed')
