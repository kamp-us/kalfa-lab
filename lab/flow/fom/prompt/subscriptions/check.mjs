import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'
import { Program } from '@kalfa/program'
import { read } from '@kalfa/fabsh'
import { connections } from '../connections.mjs'
import { run } from './subject.mjs'
import { readScript } from '../../script.ts'

const on = 'on @mine#saved -> @inbox:notify'
const mapped = 'on @mine#saved ( -> { text: .text, id: .id } -> @inbox:notify )'
// Use the exact example from a real prompt to remove the connection below.
const [bad] = await run([{client:'a',text:'disconnect @mine'}])
assert.equal(bad.reply.kind,'error')
const suggestion = bad.reply.message.match(/disconnect @\S+#\S+ -> @\S+:\w+/)?.[0]
assert.ok(suggestion,bad.reply.message)
const rows = await run([
  {client:'a',text:mapped}, {client:'b',text:on}, {client:'b',text:'@mine:save --text first'},
  {op:'restart'}, {client:'a',text:'on @mine#saved -> { id: .id, text: .text } -> @inbox:notify'},
  {client:'b',text:'on @mine#saved -> @inbox:missing'}, {client:'b',text:'on @mine#saved -> @inbox:notify -> @inbox:notify'},
  {client:'a',text:'@mine:save --text second'},
  {client:'b',text:suggestion}, {op:'restart'},
  {client:'a',text:'@mine:save --text skipped'}, {client:'a',text:on},
  {client:'a',text:'@mine:save --text fourth'},
])
for (const i of [1,4]) assert.deepEqual(rows[i].reply,{kind:'present',id:rows[0].reply.id,author:'local user'})
for (const i of [5,6]) assert.equal(rows[i].reply.kind,'error')
assert.deepEqual(rows[8].reply,{kind:'disconnected',id:rows[0].reply.id})
assert.equal(rows[11].reply.kind,'connected')
assert.notEqual(rows[11].reply.id,rows[0].reply.id)
assert.deepEqual(rows.at(-1).sends.map(call => call.input),[{id:7,text:'first'},{id:8,text:'second'},{id:10,text:'fourth'}])
assert.deepEqual(rows.at(-1).inbox.map(event => event.data),rows.at(-1).sends.map(call => call.input))

// Don't normalize genuinely different references just because both typecheck.
const Message = Schema.Struct({subject:Schema.String,body:Schema.String})
const Mail = Program.make('Mail',{args:{},operations:{},outputs:{},events:{arrived:Message}})
const Log = Program.make('Log',{args:{},outputs:{},events:{},operations:{
  write:{input:Schema.Struct({line:Schema.String}),success:Schema.Boolean,error:Schema.Never},
}})
const dir = mkdtempSync(join(tmpdir(),'mapping-'))
try {
  const mounts = new Map([['mail',Mail],['log',Log]].map(([alias,program]) => [alias,{
    program, log:Effect.succeed({notebook:alias,events:[]}),host:{identity:{notebook:alias}},
  }]))
  const line = field => `on @mail#arrived -> { line: .${field} } -> @log:write`
  const first = await connections(dir,mounts,'Ada').add(line('subject'))
  await assert.rejects(connections(dir,mounts).add(line('body')),/different mapping/)
  // A stale parse of an earlier edit cannot override the text saved for replay.
  const stale = read(line('subject'),'prompt').nodes[0]
  await assert.rejects(connections(dir,mounts).add(line('body'),stale),/different mapping/)
  assert.deepEqual(await connections(dir,mounts,'Scout').add(line('subject')),{kind:'present',id:first.id,author:'Ada'})
} finally { rmSync(dir,{recursive:true,force:true}) }

const file = text => readScript({path:'one.fab',text:`from . use inbox\nuse @mine\ninbox as sink\n${text}`})
const handler = on.replace('@inbox','@sink')
assert.equal(file(`${handler}\n${handler}`).handlers.length,2)
assert.throws(() => file(handler.replace(' ->','\n ->')),/parentheses/)
console.log('Same mapping, same connection. Changed mapping refused. Multiple single-line handlers parsed without hiding an ungrouped multiline handler.')
