import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Schema as S } from 'effect'
import { Program } from '@kalfa/program'
import { link, scriptStart } from './engine.ts'
import { linkOperation } from './operation.ts'
import { readScript } from './script.ts'

// Nothing here is named after Overnight. The field names change twice and
// the triggering event has its own entirely different amount.
const amount = S.FiniteFromString
const change = S.Struct({amount, label:S.String})
const op = (input,success=S.Boolean) => ({input,success,error:S.Never})
const meter = Program.make('Meter', {args:{threshold:S.optionalKey(amount)}, events:{changed:change}, outputs:{}, operations:{}})
const log = Program.make('Log', {args:{}, events:{}, outputs:{}, operations:{record:op(change)}})
const file = `from . use meter, log
args --budget --title
meter --threshold $budget as sensor
log as out
on @sensor#changed (
  -> { text: $title, cost: $budget }
  -> { label: .text, amount: .cost }
  -> @out:record
)`
const command = 'monitor --title "Top floor" --budget 23 as active'
const plan = (text=file, start=command, entries={meter, log}) => link(
  readScript({text,path:'monitor.fab'}),entries,{},scriptStart(start,'monitor',[],{}))
const progress = {load(){},save(){},mapped(){}}
const success = value => ({kind:'success',value})

test('one inferred value reaches startup and the handler, independently of a same-shaped event',async () => {
  const observations = []
  const job = plan()
  assert.deepEqual(job.startup,{title:'Top floor',budget:'23'})
  const opened = await Effect.runPromise(job.launch(({alias,args}) => {
    observations.push([alias,args])
    return Effect.succeed({alias, notebook:alias, async invoke(method,request) {
      observations.push([method,request.input]); return success(true)
    }})
  }))
  for (const id of ['one','two']) await opened.handle({id,source:['sensor','changed'],data:{amount:99,label:id}},progress)
  assert.deepEqual(observations,[['sensor',{threshold:23}],['out',{}],
    ['send',{label:'Top floor',amount:23}],['send',{label:'Top floor',amount:23}]])
})

test('running the same launch Effect again gives the connector fresh start values', () => {
  const observed = []
  const launch = plan().launch(({alias,args}) => {
    if (alias === 'sensor') {
      observed.push(args.threshold)
      args.threshold = 999
    }
    return Effect.succeed({alias,notebook:alias,invoke:assert.fail})
  })
  Effect.runSync(launch)
  Effect.runSync(launch)
  assert.deepEqual(observed,[23,23])
})

test('check the whole script and caller before opening; errors follow the offending token', () => {
  const openings = []
  const reject = (text,start,pattern,where) => assert.throws(() => Effect.runSync(plan(text,start).launch(entry => {
    openings.push(entry); return Effect.die('unexpected open')
  })), error => {
    assert.match(error.message,pattern)
    if (where) assert.deepEqual(error.diagnostic.fields.location,{_tag:'repo',...where})
    return true
  })
  for (const pad of ['', '\n  ']) {
    reject(file.replace('  -> { text: $title',pad+'  -> { text: $typo'),command,/Unknown name \$typo/,
      {path:'monitor.fab',line:pad ? 7 : 6,column:pad ? 16 : 14})
    reject(file.replace('meter --threshold',pad+'meter --threshold').replace('$budget as','$bad as'),command,/Invalid argument --threshold/,
      {path:'monitor.fab',line:pad ? 4 : 3,column:pad ? 21 : 19})
  }
  reject(file,command.replace('23','oops'),/Invalid argument --budget/,
    {path:'<start>',line:1,column:command.indexOf('23')+1})
  reject(file,command.replace('--budget 23 ',''),/Missing argument --budget/)
  reject(file,command.replace('as active','--title b as active'),/Invalid argument --title/)
  reject(file,command.replace('as active','--other b as active'),/Invalid argument --other/)
  reject(file.replace('--title','--title --title'),command,/Duplicate argument/)
  reject(file.replace('--title','--title --extra'),command,/Cannot infer --extra/)
  reject(file.replace('$title','$budget'),command,/Conflicting schemas for \$budget/)
  reject(file.replace('-> { text:', '$title -> { text:'),command,/Cannot shadow/)
  reject(file.replace('$title','$label'),command,/Unknown name \$label/)
  assert.deepEqual(openings,[])
})

function repeated(field, value) {
  const request = op(S.Struct({when:field}))
  const sink = Program.make('Sink',{args:{},events:{ready:S.Boolean},outputs:{},operations:{put:request}})
  const text = `from . use sink
args --date
sink as s
on @s#ready (
  -> { when: $date }
  -> @s:put
  -> { when: $date }
  -> @s:put
)`
  return plan(text,`monitor --date "${value}" as active`,{sink})
}

test('an optional field keeps checks added before or after optionalKey', () => {
  for (const field of [S.optionalKey(S.String).check(S.isMinLength(3)),S.optionalKey(S.String.check(S.isMinLength(3)))]) {
    assert.throws(() => repeated(field,'x'),/Invalid argument --date/)
    assert.deepEqual(repeated(field,'abc').startup,{date:'abc'})
  }
})

test('a connector cannot edit a date that the same handler reads again',async () => {
  const values = []
  const job = await Effect.runPromise(repeated(S.DateFromString,'2025-02-10').launch(({alias}) =>
    Effect.succeed({alias,notebook:alias,async invoke(_,request) {
      const date = request.input.when
      values.push(date.getUTCFullYear())
      date.setUTCFullYear(2035)
      return success(true)
    }})))
  for (const id of ['a','b']) await job.handle({id,source:['s','ready'],data:true},progress)
  assert.deepEqual(values,[2025,2025,2025,2025])
})

test('a scripted operation distinguishes instance configuration, original input and latest reply',async () => {
  const entry = S.Struct({id:S.String})
  const sink = S.Struct({ticket:S.String,revision:S.String,workspace:S.String})
  const tool = Program.make('Tool',{args:{root:S.String},events:{},outputs:{},operations:{
    load:op(entry,entry), record:op(sink),
  }})
  const text = `from . use tool
args --folder
tool --root $folder as store
operations publish --id (
  -> @store:load
  -> { ticket: $id, revision: .id, workspace: $folder }
  -> @store:record
)`
  const compile = text => linkOperation({text,path:'publish.fab'},{tool})
  const script = compile(text)
  assert.equal(script.program.args.folder,S.String)
  const calls = []
  const launch = folder => Effect.runPromise(script.configure({folder}).launch(({alias,args}) => {
    assert.deepEqual(args,{root:folder})
    return Effect.succeed({alias,notebook:folder,async invoke(_,request) {
      if (request.target[1] === 'load') return success({id:'rev-'+request.input.id})
      calls.push([folder,request.input]); return success(true)
    }})
  }))
  const a = await launch('left'), b = await launch('right')
  for (const [n,client] of [a,b,a].entries()) {
    const id = String(n)
    await client.invoke('send',{id,notebook:'editor',target:['editor','publish'],input:{id}})
  }
  assert.deepEqual(calls,['left','right','left'].map((workspace,n) =>
    [workspace,{workspace,ticket:String(n),revision:'rev-'+n}]))
  assert.throws(() => compile(text.replaceAll('folder','id')),/Cannot shadow \$id/)
})
