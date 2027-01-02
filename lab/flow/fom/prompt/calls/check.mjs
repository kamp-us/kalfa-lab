import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { read } from '@kalfa/fabsh'
import { Program } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { Effect, Schema as S } from 'effect'
import { calls } from '../calls.mjs'
import { journal, log } from '../../composition/programs.mjs'
import { run } from './subject.mjs'
import { withRoom } from '../subject.mjs'

// An unrelated Program with new flags should work without editing the shell.
const reply = S.Struct({repo:S.String, count:S.Int, branch:S.optionalKey(S.String)})
const Inspect = Program.make('Inspect', {
  args:{}, outputs:{}, events:{}, operations:{
    inspect:{input:reply, success:reply, error:S.Json},
    other:{input:reply, success:reply, error:S.Struct({id:S.String})},
  },
})
const work = []
const live = Inspect.implement(() => Effect.succeed({outputs:{}, operations:{
  inspect: input => Effect.sync(() => { work.push(input); return input }),
  other: () => Effect.die('Missing answers must not be resent'),
}}))
const dir = mkdtempSync(join(tmpdir(),'calls-check-'))
const connect = body => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Inspect,live,journal(dir,'inspect'))
  const [birth] = yield* Effect.promise(() => log(dir,'inspect',Inspect))
  const mount = {program:Inspect,host:{...host,identity:{notebook:birth.state.notebook}}}
  const direct = calls(dir,new Map([['test',mount]]))
  return yield* Effect.promise(() => body(direct))
})))
try {
  const expected = [{repo:'007',count:7},{repo:'007',count:10,branch:'trunk'}]
  const before = await connect(async direct => {
    for (const [i,line] of ['--repo 007 --count 7','--count 1e1 --branch trunk --repo "007"'].entries()) {
      const [node] = read(`@test:inspect ${line}`,'prompt').nodes
      assert.deepEqual(await direct.submit(node),{kind:'success',value:expected[i]})
    }
    return direct.check(true)
  })
  assert.deepEqual(await connect(direct => direct.check(true)),before)
  assert.deepEqual(before.map(row => row.input),expected)
  assert.deepEqual(work,expected)
  // A submission was persisted but never reached the host. Even a broad
  // declared refusal cannot turn transport uncertainty into a known answer.
  const file = join(dir,'calls.json')
  const submitted = JSON.parse(readFileSync(file,'utf8'))
  const missing = ['inspect','other'].map(operation => ({...submitted[0],operation,request:`missing:${operation}`}))
  writeFileSync(file,JSON.stringify([...missing,...submitted]))
  const after = await connect(direct => direct.check(true))
  assert.deepEqual(after.slice(0,2).map(row => row.reply),missing.map(() => ({kind:'unknown',reason:'OutcomeUnknown'})))
  assert.deepEqual(after.slice(2),before)
  assert.deepEqual(work,expected)
} finally { rmSync(dir,{recursive:true,force:true}) }

const line = text => ({op:'line',text})
const bad = ['@mine:archive --id "7"','@mine:archive --id 7.5','  @mine:archive --id 7.5',
  '@mine:archive --id 0x7','@mine:archive --id 7 --id 8','@mine:archive','@mine:toString --id 7']
const rows = await run([...bad.map(line),line('@mine:save --text 007'),line('@mine:archive --id 7'),{op:'all'}])
for (const [i,column] of [20,20,22,20,22,7,7].entries()) {
  assert.equal(rows[i].reply.kind,'error')
  assert.equal(rows[i].reply.column,column)
  assert.match(rows[i].reply.message,/archive/)
  assert.deepEqual(rows[i].calls,[])
}
assert.deepEqual(rows.at(-1).reply.map(r => r.input),[{text:'007'},{id:7}])
console.log('Quoted text, decimal, integer, flags in either order, optional key, moved error and a second Program.')

// IDs are local to a notebook. Either Archive could return edit 41, and
// either Undo could succeed. Check each book before the next edit can hide it.
const mine = {id:7,text:'mix one'}, can = {id:7,text:'mix two'}
const search = book => line(`@${book}:search --text mix`)
const pair = await run([
  line('@mine:save --text "mix one"'), line('@can:save --text "mix two"'),
  line('@can:archive --id 7'), search('mine'), search('can'),
  line('@mine:archive --id 7'), {op:'restart'},
  line('@can:undoArchive --edit 41'), search('mine'), search('can'),
  {op:'restart'}, {op:'all'},
])
const archived = {kind:'success',value:{edit:41}}
assert.deepEqual(pair[2].reply, archived)
assert.deepEqual(pair[3].reply, {kind:'found',book:'mine',notes:[mine]})
assert.deepEqual(pair[4].reply, {kind:'found',book:'can',notes:[]})
assert.deepEqual(pair[5].reply, archived)
assert.deepEqual(pair[7].reply, {kind:'success',value:can})
assert.deepEqual(pair[8].reply, {kind:'found',book:'mine',notes:[]})
assert.deepEqual(pair[9].reply, {kind:'found',book:'can',notes:[can]})
assert.deepEqual(pair.at(-1).events,[
  {actor:'mine',name:'saved',data:mine}, {actor:'can',name:'saved',data:can},
  {actor:'can',name:'archived',data:{id:7}}, {actor:'mine',name:'archived',data:{id:7}},
  {actor:'can',name:'restored',data:can},
])
const sent = pair.at(-2).calls
const notebooks = {mine:sent[0].notebook,can:sent[1].notebook}
assert.notEqual(notebooks.mine,notebooks.can)
assert.deepEqual(sent.map(call => call.actor),['mine','can','can','mine','can','mine','can','mine','can'])
const inspection = pair.at(-1)
const lookups = inspection.calls.slice(sent.length)
const replies = pair.slice(0,-1).filter(row => row.reply !== null)
assert.equal(new Set(sent.map(call => call.request)).size,sent.length)
assert.equal(lookups.length,sent.length)
assert.deepEqual(inspection.reply,sent.map((call,index) => {
  const {actor,operation,input,request} = call
  assert.equal(call.method,'send')
  assert.equal(call.notebook,notebooks[actor])
  assert.deepEqual(lookups.find(row => row.request === request),{...call,method:'lookup'})
  return {actor,operation,input,request,reply:replies[index].reply}
}))
console.log('Both books had note 7 and edit 41. Archive and Undo reached the selected book, including lookup.')

// A pre-upgrade room only has saves.json. Preserve both its request ID and
// the Save-only command even when later calls use other operations.
await withRoom(async ({dir,launch,restart}) => {
  async function history(...args) {
    const client = launch('client.mjs','--answers',...args)
    const rows = JSON.parse(await client.line())
    await client.close()
    return rows
  }
  const first = launch('client.mjs')
  await first.connect()
  const saved = await first.send('@mine:save --text original')
  await first.close()
  const path = join(dir,'calls.json')
  const [{notebook,request}] = JSON.parse(readFileSync(path,'utf8'))
  const original = {book:'mine',request,text:'original'}
  writeFileSync(join(dir,'saves.json'),JSON.stringify([{...original,notebook}]))
  rmSync(path)
  await restart()
  assert.deepEqual(await history(),[{...original,reply:saved}])
  const next = launch('client.mjs')
  await next.connect()
  assert.deepEqual(await next.send('@mine:archive --id 7'),{kind:'success',value:{edit:41}})
  await next.close()
  await restart()
  assert.deepEqual(await history(),[{...original,reply:saved}])
  const all = await history('--all')
  assert.deepEqual(all.map(row => row.operation),['save','archive'])
  assert.equal(all[0].request,request)
  assert.deepEqual(all[0].reply,saved)
})
console.log('A legacy Save receipt survived upgrade and Archive without a new Save.')
