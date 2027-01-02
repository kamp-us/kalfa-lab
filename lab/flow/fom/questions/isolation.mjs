// One saved, unsent review must not strand a sibling's committed question.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Effect } from 'effect'

const cut = process.argv[2] === '--cut'
const original = process.env.FABSH_LAB_ROOT
const root = cut ? original : realpathSync(mkdtempSync(join(process.cwd(),'.questions-')))
const file = join(root,'examples/questions/decision.fab')
const dir = join(root,'interrupted'), progress = join(dir,'progress.json')
const attempts = join(root,'attempts')
const scan = {op:'scan',path:'./exports/b.wav'}, list = {op:'questions'}
const route = {actor:'desk',operation:'choose'}
const read = path => JSON.parse(readFileSync(path,'utf8'))
const traffic = () => readFileSync(attempts,'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))

// Record the native operation actually selected, even if a resend would deduplicate.
// Like trace.mjs, wrap only the IO boundary, before importing the room.
globalThis.observeReviewer = (host,notebook) => {
  function wrap(client,method,id) {
    const operations = {...client.operations}
    for (const operation of ['review','answer']) operations[operation] = input => Effect.gen(function* () {
      appendFileSync(attempts,JSON.stringify({method,notebook,id,operation,input})+'\n')
      return yield* client.operations[operation](input)
    })
    return {...client,operations}
  }
  return {...host,client:id => wrap(host.client(id),'send',id),
    recover:pending => wrap(host.recover(pending),'lookup',pending.id)}
}
globalThis.afterStore = path => {
  if (path === progress && read(path).some(([,s]) => s.kind === 'waiting' && s.request.target[0] === 'left')) {
    process.kill(process.pid,'SIGKILL')
  }
}
const native = new URL('../../host.ts',import.meta.url).href
const store = new URL('../prompt/progress.mjs',import.meta.url).href
registerHooks({load(url,context,next) {
  const result = next(url,context)
  if (url !== native && !(cut && url === store)) return result
  const source = String(result.source)
  const [site,replacement] = url === native
    ? ['bind(notebook, program, host)', `bind(notebook, program, program.name === 'Reviewer' ? globalThis.observeReviewer(host,notebook) : host)`]
    : ["renameSync(path+'.next',path)", "renameSync(path+'.next',path); globalThis.afterStore(path)"]
  assert.equal(source.split(site).length,2,site)
  return {...result,source:source.replace(site,replacement)}
}})

const {live} = await import('../prompt/live.mjs')
const {PendingDelivery} = await import('../demo/session.mjs')
const {log} = await import('../composition/programs.mjs')
const visit = (room,fn) => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const submit = yield* live(room,file)
  yield* Effect.promise(() => fn(submit))
})))
async function start(submit) {
  assert.equal((await submit({op:'line',text:'decision as desk'})).kind,'started')
  assert.equal((await submit(scan)).kind,'scan')
}

async function control() {
  const room = mkdtempSync(join(root,'control-')), path = join(room,'progress.json')
  let open
  await visit(room,async submit => {
    await start(submit)
    open = await submit(list)
    assert.equal(open.length,1)
    assert.ok(open[0].id)
  })
  const rows = read(path), questions = rows.filter(([key]) => JSON.parse(key)[1] === 'question')
  assert.equal(questions.length,1)
  const [[slot,row]] = questions
  assert.equal(row.id,open[0].id)
  assert.equal(new Map(rows).get(JSON.stringify(['delivered',JSON.parse(slot)[0]])),true)
  const lost = rows.filter(([key]) => key !== slot)
  writeFileSync(path,JSON.stringify(lost))
  await assert.rejects(visit(room,async () => assert.fail('Lost question admitted')),/Missing original question history/)
  assert.deepEqual(read(path),lost)
  writeFileSync(path,JSON.stringify(rows))
  await visit(room,async submit => {
    assert.deepEqual(await submit(list),open)
    await answer(room,submit,open[0],row.notebook)
  })
  const right = await ledger('right',room)
  assert.equal(right.steps.length,2)
  assert.deepEqual(traffic().at(-1),decision(right,open[0].data))
  console.log('Control: delivered question %s removed alone: rejected; restored original ID and answered.',row.id)
}

async function answer(room,submit,question,notebook) {
  const input = {change:question.data.change,decision:'keep'}
  const reply = {op:'reply',id:question.id,text:`@desk:choose --decision keep --change ${input.change}`}
  // The server releases the direct reply before draining events.
  let drain
  assert.deepEqual(await submit(reply,work => { drain = work }),{kind:'success',value:input})
  try { await drain() } catch (error) { if (room !== dir || !(error instanceof PendingDelivery)) throw error }
  assert.deepEqual(await submit(list),[])
  assert.equal((await submit(reply)).kind,'error')
  const calls = read(join(room,'calls.json'))
  assert.equal(calls.length,1)
  assert.ok(calls[0].request)
  assert.deepEqual(calls,[{...route,notebook,request:calls[0].request,question:question.id,input}])
}

function decision(right,data) {
  const {cmd,value} = right.steps[1], input = {change:data.change,decision:'keep'}
  assert.ok(cmd.id)
  assert.deepEqual([cmd.operation,cmd.input,value.writes['["decisions"]'],value.writes['["outstanding"]']],['answer',input,[input],[]])
  return {method:'send',notebook:right.notebook,id:cmd.id,operation:'answer',input}
}

async function ledger(alias,room = dir) {
  const rows = await log(room,`instances/${alias}`,{name:alias === 'files' ? 'Watch' : 'Reviewer'})
  const notebook = rows[0].state.notebook, steps = []
  assert.ok(notebook)
  for (const row of rows) {
    if (row._tag !== 'message') continue
    assert.notEqual(row.msg._tag,'step_err')
    if (row.msg._tag !== 'step_ok') continue
    assert.equal(rows.filter(r => r._tag === 'applied' && r.sourceId === row.id).length,1)
    steps.push({event:JSON.stringify([notebook,row.id,0]),...row.msg})
  }
  return {notebook,steps}
}

async function trial() {
  mkdirSync(dir)
  writeFileSync(attempts,'')
  const child = spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--cut'],{timeout:30000,encoding:'utf8'})
  if (child.error) throw child.error
  assert.equal(child.signal,'SIGKILL',child.stderr)
  assert.deepEqual(traffic(),[])
  const files = await ledger('files'), left = await ledger('left'), right = await ledger('right')
  assert.notEqual(left.notebook,right.notebook)
  assert.deepEqual([files.steps.length,left.steps,right.steps],[1,[],[]])
  const [source] = files.steps, data = source.cmd.input
  assert.equal(data.path,scan.path)
  assert.ok(data.change)
  assert.deepEqual(source.value.events,[{_tag:'event',name:'scanned',data}])
  const waiting = read(progress).filter(([,s]) => s.kind === 'waiting')
  assert.equal(waiting.length,1)
  const [[key,state]] = waiting, {id} = state.request
  assert.ok(id)
  assert.equal(JSON.parse(key)[0],source.event)
  assert.deepEqual(state.request,{id,notebook:left.notebook,target:['left','review'],input:data})
  console.log('Cut after save, no sends:',state.request)
  const lookup = {method:'lookup',notebook:left.notebook,id,operation:'review',input:data}
  let question, review
  const failures = []
  for (const pass of [1,2]) {
    const before = traffic().length
    let opened = false
    try {
      await visit(dir,async submit => {
        opened = true
        const open = await submit(list)
        assert.equal(open.length,1)
        assert.ok(open[0].id)
        question ??= {id:open[0].id,...route,data}
        assert.deepEqual(open,[question])
        if (pass === 2) await answer(dir,submit,question,right.notebook)
      })
    } catch (error) {
      if (opened) throw error
      failures.push(error)
      console.error(`Reopen ${pass}: ${error.message}`)
    }
    assert.deepEqual(await ledger('files'),files)
    assert.deepEqual(await ledger('left'),left)
    assert.deepEqual(new Map(read(progress)).get(key),state)
    const current = await ledger('right')
    assert.equal(current.notebook,right.notebook)
    const answered = pass === 2 && opened
    assert.equal(current.steps.length,answered ? 2 : 1)
    review ??= current.steps[0]
    assert.deepEqual(current.steps[0],review)
    assert.ok(review.cmd.id)
    assert.deepEqual([review.cmd.operation,review.cmd.input,review.value.events],['review',data,[{_tag:'event',name:'asks',data}]])
    const batch = traffic().slice(before)
    assert.deepEqual(batch[0],lookup)
    const sends = batch.filter(t => t.notebook !== left.notebook)
    for (const entry of batch) if (entry.notebook === left.notebook) assert.deepEqual(entry,lookup)
    const expected = []
    if (pass === 1) expected.push({method:'send',notebook:right.notebook,id:review.cmd.id,operation:'review',input:data})
    if (answered) expected.push(decision(current,data))
    assert.deepEqual(sends,expected)
    const saved = new Map(read(progress)).get(JSON.stringify([review.event,'question']))
    console.log(`Reopen ${pass}:`,batch.map(t => `${t.method} ${t.operation} ${t.id}`),`applied right asks ${review.event}; question ${saved?.id ?? 'absent'}`)
    if (opened) assert.equal(saved.id,question.id)
  }
  if (failures.length) throw new AggregateError(failures,'Room unavailable with an unconfirmed sibling')
}

if (cut) await visit(dir,start)
else try {
  const source = readFileSync(join(original,'examples/questions/decision.fab'),'utf8')
  mkdirSync(join(root,'examples/questions'),{recursive:true})
  writeFileSync(file,source.replace('resolve','choose').replace('on @files#scanned','on @files#scanned -> @left:review\non @files#scanned'))
  process.env.FABSH_LAB_ROOT = root
  await control()
  await trial()
} finally {
  process.env.FABSH_LAB_ROOT = original
  rmSync(root,{recursive:true,force:true})
}
