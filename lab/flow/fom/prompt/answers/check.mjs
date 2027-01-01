import assert from 'node:assert/strict'
import { run } from './subject.mjs'
import { run as prompt } from '../subject.mjs'

const text = './exports/mix.wav: lower the kick'
const save = {op:'save',book:'mine',text}
const answers = {op:'answers'}
const restart = {op:'restart'}
const rows = await run([
  answers, {...save,lose:true}, {...save,lose:true,text:' '}, restart, answers,
  {op:'replace'}, save, answers, restart, answers,
  {op:'restore'}, answers, save, {op:'archive',book:'mine',id:7},
  {op:'search',book:'mine',text:'kick'}, answers, answers,
])
const saved = id => ({kind:'saved',book:'mine',id,text})
const unknown = {kind:'unknown',reason:'Original notebook unavailable'}
const invalid = {kind:'refused',error:'InvalidNote'}
assert.deepEqual(rows[0].reply,[])
assert.equal(rows[1].reply,null)
assert.equal(rows[2].reply,null)
assert.equal(rows[3].calls.length,2)
assert.deepEqual(rows[6].reply,saved(7))
assert.deepEqual(rows[12].reply,saved(8))
assert.deepEqual(rows[14].reply,{kind:'found',book:'mine',notes:[{id:8,text}]})
const sends = rows.at(-1).calls.filter(x => x.method === 'send')
assert.equal(sends.length,4)
assert.equal(new Set(sends.map(row => row.request)).size,4)
assert.notEqual(sends[0].notebook,sends[2].notebook)
assert.equal(sends[0].notebook,sends[3].notebook)
function checkLookups(actual,expected) {
  assert.equal(actual.length,expected.length)
  assert.deepEqual(new Set(actual),new Set(expected.map(send => ({...send,method:'lookup'}))))
}
function check(index,expected) {
  const {calls,reply} = rows[index]
  const lookups = calls.slice(rows[index-1].calls.length)
  checkLookups(lookups,sends.slice(0,expected.length).filter((_,i) => expected[i] !== unknown))
  assert.deepEqual(reply,expected.map((result,i) => ({book:'mine',request:sends[i].request,text:sends[i].text,reply:result})))
}
check(4,[saved(7),invalid])
check(7,[unknown,unknown,saved(7)])
check(9,[unknown,unknown,saved(7)])
check(11,[saved(7),invalid,unknown])
check(15,[saved(7),invalid,unknown,saved(8)])
check(16,[saved(7),invalid,unknown,saved(8)])
assert.deepEqual(rows.at(-1).saved.map(({id}) => id),[7,7,8])
console.log('lost 7 and InvalidNote; replacement also saved 7; original unavailable, then recovered; active 8 only')

// No competing Save: a lookup that silently fills the gap would create note 7.
const missing = await run([{...save,op:'reject'}, answers, restart, answers,
  {op:'search',book:'mine',text:'kick'}])
const [send] = missing[0].calls
assert.ok(send.request && send.notebook)
assert.deepEqual(missing[0].reply,{kind:'unknown',reason:'NotAccepted'})
const calls = [send]
for (const [i,row] of missing.entries()) {
  if (i === 1 || i === 3) {
    calls.push({...send,method:'lookup'})
    assert.deepEqual(row.reply,[{book:'mine',text,request:send.request,reply:{kind:'unknown',reason:'OutcomeUnknown'}}])
  }
  assert.deepEqual(row.calls,calls)
  assert.deepEqual(row.saved,[])
}
assert.deepEqual(missing.at(-1).reply,{kind:'found',book:'mine',notes:[]})
console.log('input write refused; one send, two unanswered lookups, no note')

// Keep the gap uninspected until the same notebook has a matching note.
const [gap,reopened,fresh,inspection] = await run([{...save,op:'reject'},restart,save,answers])
const [first,second] = fresh.calls
assert.deepEqual(gap.calls,[first])
assert.deepEqual(reopened.calls,[first])
assert.deepEqual(gap.reply,{kind:'unknown',reason:'NotAccepted'})
assert.deepEqual(fresh.reply,saved(7))
assert.notEqual(first.request,second.request)
assert.deepEqual(second,{...first,request:second.request})
checkLookups(inspection.calls.slice(2),[first,second])
assert.deepEqual(inspection.reply,[
  {book:'mine',text,request:first.request,reply:{kind:'unknown',reason:'OutcomeUnknown'}},
  {book:'mine',text,request:second.request,reply:saved(7)},
])
assert.deepEqual(inspection.saved,[{notebook:first.notebook,id:7,text}])
console.log('same notebook and text: unknown first request, fresh Save 7, no resend')

const path = './exports/mix.wav'
const line = text => ({op:'line',client:'a',text})
const job = await prompt([
  {op:'open',client:'a'}, line('remind with { book: @mine } as today'),
  line(`@mine:save --text "${text}"`), {op:'close',client:'a'}, answers, answers, {op:'scan',path},
])
assert.deepEqual(job[1].reply,{kind:'started',alias:'today',book:'mine'})
assert.deepEqual(job[2].reply,saved(7))
const request = job[4].reply[0].request
assert.ok(request)
for (const row of job.slice(4,6)) {
  assert.deepEqual(row.reply,[{book:'mine',text,request,reply:saved(7)}])
  assert.deepEqual(row.reviews,[])
  assert.deepEqual(row.reports,[])
}
const {reports,reviews} = job.at(-1)
const change = reports[0].change
assert.ok(change)
assert.deepEqual(reviews,[{path,change,notes:[{id:7,text}]}])
assert.deepEqual(reports,[{path,change,ids:[7]}])
console.log('Remind: Save, two inspections, no reports until scan; one review and one report for 7')
