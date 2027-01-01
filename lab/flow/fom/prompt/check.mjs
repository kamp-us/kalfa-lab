import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { run } from './subject.mjs'

// In particular, leave the room with NO connected prompts between starting
// the script and starting the prompt that makes the first Save.
const path = './exports/mix.wav'
const text = `${path}: lower the kick`
const start = 'remind with { book: @mine } as today'
const save = `@mine:save --text "${text}"`
const scan = {op:'scan',path}
const line = (client,text) => ({op:'line',client,text})
const rows = await run([
  {op:'open',client:'a'}, line('a',start.replace('@mine','@gone')),
  line('a',start.replace('today','mine')), line('a',start), {op:'close',client:'a'},
  {op:'open',client:'b'}, line('b',save.replace(':save',': save')),
  line('b',save.replace(':save','  :save')), line('b',save), {op:'close',client:'b'},
  scan, {op:'restart'}, {op:'open',client:'a'}, line('a','@mine:search --text "kick"'),
  line('a',start.replace('@mine','@can')), line('a',save), {op:'close',client:'a'}, scan,
])
const first = {id:7,text}, second = {id:8,text}
for (const [index,column] of [[1,21],[2,32],[6,7],[7,6]]) {
  assert.equal(rows[index].reply.kind,'error')
  assert.equal(rows[index].reply.column,column)
}
assert.deepEqual(rows[3].reply,{kind:'started',alias:'today',book:'mine'})
assert.deepEqual(rows[8].reply,{kind:'saved',book:'mine',...first})
for (const row of rows.slice(0,10)) {
  assert.deepEqual(row.reports,[])
  assert.deepEqual(row.reviews,[])
}
const [a,b] = rows.at(-1).reports.map(report => report.change)
assert.ok(a && b && a !== b)
for (const row of rows.slice(10,17)) {
  assert.deepEqual(row.reviews,[{path,change:a,notes:[first]}])
  assert.deepEqual(row.reports,[{path,change:a,ids:[7]}])
}
assert.deepEqual(rows[13].reply,{kind:'found',book:'mine',notes:[first]})
assert.equal(rows[14].reply.kind,'error')
assert.deepEqual(rows[15].reply,{kind:'saved',book:'mine',...second})
assert.deepEqual(rows.at(-1).reviews,[...rows[10].reviews,{path,change:b,notes:[first,second]}])
assert.deepEqual(rows.at(-1).reports,[...rows[10].reports,{path,change:b,ids:[7,8]}])
console.log('no prompts left: scan reported 7; clean reopen, search and repeat Save: next scan reported 7 and 8')

// A declaration alone isn't a listener. Fix the file before starting, then
// change it again after starting: reopening must use the saved job.
const source = readFileSync(new URL('../remind/remind.fab',import.meta.url),'utf8')
const other = text.replace('kick','bass')
const saved = await run([
  {op:'open',client:'a'}, line('a',save), line('a',`@can:save --text "${other}"`),
  {op:'edit',source:source.replace('on @files#scanned','on @report#reported')},
  line('a',start), {op:'edit',source}, line('a',start.replace('@mine','@can')),
  {op:'close',client:'a'}, {op:'edit',source:source.replace('./exports','./renders')},
  {op:'restart'}, {op:'open',client:'b'}, line('b','@can:search --text "mix"'),
  line('b','@mine:search --text "mix"'), {op:'close',client:'b'}, scan,
])
assert.deepEqual(saved[1].reply,{kind:'saved',book:'mine',...first})
assert.deepEqual(saved[2].reply,{kind:'saved',book:'can',id:7,text:other})
assert.equal(saved[4].reply.kind,'error')
assert.match(saved[4].reply.message,/handler for a Watch scanned event/)
assert.deepEqual(saved[6].reply,{kind:'started',alias:'today',book:'can'})
assert.deepEqual(saved[11].reply,{kind:'found',book:'can',notes:[{id:7,text:other}]})
assert.deepEqual(saved[12].reply,{kind:'found',book:'mine',notes:[first]})
assert.deepEqual(saved[13].reviews,[])
const last = saved.at(-1)
assert.equal(last.reports.length,1)
assert.deepEqual(last.reports[0].ids,[7])
assert.deepEqual(last.reviews,[{path,change:last.reports[0].change,notes:[{id:7,text:other}]}])
console.log('same ID in both books: saved choice and original watch path survived the file edit and restart')
