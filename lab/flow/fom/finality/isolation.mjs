// #98: a parent handler calls an ended child ahead of a different event.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { Effect } from 'effect'

// Observe the selected connection, not just native applications: a refusal at
// the child's door (or a cached retry) need not add anything to its journal.
const engine = new URL('../engine.ts',import.meta.url).href
const host = new URL('../../host.ts',import.meta.url).href
registerHooks({load(url,context,next) {
  const result = next(url,context)
  if (url !== engine && url !== host) return result
  let source = String(result.source)
  function replace(match,replacement) {
    assert.equal(source.split(match).length,2,match)
    source = source.replace(match,replacement)
  }
  if (url === engine) {
    replace('return target.invoke(method, request)',
      'return globalThis.selected(method,request,() => target.invoke(method, request))')
  } else {
    replace('return client.operations[name]!(input)', `globalThis.native({kind,id,notebook,name,input})
      return client.operations[name]!(input)`)
    replace('entry.connect(alias, instanceJournal(directory, alias),',
      'entry.connect(alias, globalThis.storage(directory,alias,instanceJournal(directory, alias)),')
  }
  return {...result,source}
}})
const {live} = await import('../prompt/live.mjs')
const {log,read} = await import('../composition/programs.mjs')
const {PendingDelivery} = await import('../demo/session.mjs')
const original = process.env.FABSH_LAB_ROOT
const root = mkdtempSync(join(process.cwd(),'.isolation-'))
const folder = 'examples/overnight/configured'
const file = join(root,folder,'follow.fab')
const line = text => ({op:'line',text})
const key = (...parts) => JSON.stringify(parts)
const packet = {id:'51',url:'51',revision:'51',body:'sample check'}
const flag = {commentId:'51',reason:'sample check'}

async function trial(control) {
  const target = control ? 'spare' : 'night'
  const dir = mkdtempSync(join(root,target+'-'))
  // Both events exist before the late call. Collection visits day before
  // backlog; the flag depends only on backlog, never on the late reply.
  const relay = '{ id: .commentId, url: .commentId, revision: .commentId, body: .evidence }'
  const parent = readFileSync(join(original,folder,'follow.fab'),'utf8')
  writeFileSync(file,parent.replace('as night',`as night
once --repository ink --intent fix --scope docs as day
${control ? 'once --repository ink --intent fix --scope test as spare' : ''}
feedback --repository ink as backlog`)
    .replace('events reviewed @night#reviewed','events reviewed @day#reviewed')
    .replace(/on @night#reviewed[\s\S]*/,`on @night#reviewed ( -> ${relay} -> @day:receive )
on @night#reviewed ( -> ${relay} -> @backlog:receive )
on @day#reviewed ( -> ${relay} -> @${target}:receive )
on @backlog#commented ( -> { commentId: .id, reason: .body } -> @ledger:flag )
`))
  const attempts = [], native = [], reports = []
  let refused, phase
  globalThis.selected = async (method,request,invoke) => {
    const row = {phase,method,request:structuredClone(request)}
    attempts.push(row)
    const outcome = await invoke()
    row.outcome = outcome.kind
    return outcome
  }
  globalThis.native = row => native.push(row)
  // Refuse only the first physical append of a call to a still-open child.
  // Program itself decides whether this is NotAccepted; don't stub its reply.
  globalThis.storage = (directory,alias,store) => {
    if (directory !== join(dir,'children/spare') || alias !== 'pr') return store
    return {...store,async appendFenced(stream,batch,expected) {
      const call = batch.map(s => JSON.parse(s).record).find(r => r.msg?._tag === 'call')
      if (call && !refused) {
        refused = call.msg.id
        return {_tag:'journal_io',operation:'append',message:'temporary refusal',uncertain:false}
      }
      return store.appendFenced(stream,batch,expected)
    }}
  }
  // The prompt's original submit also traverses @night, with its own ID.
  let submit
  const selected = alias => attempts.filter(a => a.request.target[0] === alias && a.request.id !== submit)
  const steps = async path => {
    const rows = await log(dir,path,{name:'Feedback'})
    const notebook = rows[0].state.notebook
    assert.ok(notebook)
    const results = rows.filter(r => r.msg?._tag === 'step_ok' || r.msg?._tag === 'step_err')
    for (const r of results) {
      assert.equal(r.msg._tag,'step_ok')
      assert.equal(rows.filter(a => a._tag === 'applied' && a.sourceId === r.id).length,1)
      assert.ok(r.msg.cmd.id)
    }
    return {notebook,results}
  }
  let history, late, queued, checkpoint, ending, delivered
  const error = console.error
  console.error = (...args) => reports.push(args.join(' '))
  try {
    for (phase of ['submit','reopen','again']) {
      await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
        const call = yield* live(dir,file)
        yield* Effect.promise(async () => {
          if (phase === 'submit') {
            const started = await call(line('follow as desk'))
            assert.equal(started.kind,'started',started.message)
            let dispatch
            const reply = await call(line('@desk:submit --id 51 --url here --revision rev51 --body fix'),fn => { dispatch = fn })
            assert.deepEqual(reply,{kind:'success',value:true})
            await dispatch().catch(e => {
              if (!control || !(e instanceof PendingDelivery)) throw e
              reports.push(e.message)
            })
          }
          const current = await call({op:'history',text:'@desk#reviewed'})
          history ??= current
          assert.deepEqual(current,history)
        })
      })))
      const calls = read(dir,'calls.json')
      submit ??= calls[0].request
      assert.ok(submit)
      assert.deepEqual(calls.map(c => c.request),[submit])
      const emitted = read(dir,'children/night/progress.json').flatMap(([,s]) => s.emission ?? [])
      ending ??= emitted[0]
      assert.ok(ending.id && ending.final)
      assert.deepEqual(emitted,[ending])
      const [event] = history.events
      assert.ok(event.id && event.id !== ending.id)
      assert.deepEqual(history.events,[{id:event.id,data:{commentId:'51',evidence:'sample check'}}])
      const state = new Map(read(dir,'progress.json'))
      checkpoint = state.get(key(event.id,2))
      const backlog = await steps('instances/backlog')
      assert.equal(backlog.results.length,1)
      const [source] = backlog.results
      assert.equal(source.msg.value.events[0].name,'commented')
      assert.deepEqual(source.msg.cmd.input,packet)
      queued ??= key(backlog.notebook,source.id,0)
      assert.equal(key(backlog.notebook,source.id,0),queued)
      const {notebook,results} = await steps(`children/${target}/instances/pr`)
      late ??= selected(target)[0].request
      assert.ok(late.id)
      assert.deepEqual(late,{id:late.id,target:[target,'receive'],input:packet,notebook})
      assert.deepEqual(selected('backlog').map(a => a.request.id),[source.msg.cmd.id])
      assert.ok(attempts.indexOf(selected('backlog')[0]) < attempts.indexOf(selected(target)[0]))
      if (selected('ledger').length) assert.ok(attempts.indexOf(selected(target)[0]) < attempts.indexOf(selected('ledger')[0]))
      if (control && phase === 'submit') {
        assert.equal(refused,late.id)
        assert.equal(checkpoint.kind,'retry')
        assert.deepEqual(checkpoint.request,late)
        assert.equal(results.length,0)
      } else {
        assert.equal(results.length,1)
        assert.equal(results[0].msg.cmd.operation,'receive')
        assert.equal(results[0].msg.cmd.id,control ? late.id : submit)
      }
      const ledger = await steps('instances/ledger')
      assert.equal(ledger.results.length,1,`independent flag must arrive during ${phase}`)
      if (!control) {
        assert.deepEqual(checkpoint,{kind:'undelivered',request:late,ending:'reviewed'})
        assert.deepEqual(reports,['@night:receive was not delivered. Its recipient ended with #reviewed.'])
      }
      if (ledger.results.length || delivered) {
        delivered ??= ledger.results
        assert.deepEqual(ledger.results,delivered)
      }
      console.log(target,phase,JSON.stringify({event:event.id,queued,
        traffic:selected(target).filter(a => a.phase === phase).map(a => [a.method,a.request.id,a.outcome]),
        checkpoint:checkpoint?.kind,ledger:ledger.results.map(r => r.msg.cmd.id),reports}))
    }
  } finally { console.error = error }
  assert.deepEqual(selected(target).map(a => [a.phase,a.method]),control
    ? [['submit','send'],['reopen','send']] : [['submit','send']],`Unexpected traffic to @${target}:receive`)
  for (const a of selected(target)) assert.deepEqual(a.request,late)
  assert.deepEqual(native.filter(n => n.id === late.id).map(n => n.kind),control ? ['send','send'] : [])
  if (control) assert.deepEqual(selected(target).map(a => a.outcome),['notAccepted','success'])
  if (control) assert.deepEqual(checkpoint,{kind:'done'})
  const state = new Map(read(dir,'progress.json'))
  assert.equal(state.get(key('delivered',history.events[0].id)),true)
  assert.equal(state.get(key('delivered',queued)),true)
  const {notebook,results} = await steps('instances/ledger')
  assert.equal(results.length,1)
  const [{msg}] = results
  assert.deepEqual([msg.cmd.operation,msg.cmd.input,msg.value.reply],['flag',flag,true])
  assert.deepEqual(msg.value.events,[{_tag:'event',name:'flagged',data:flag}])
  assert.deepEqual(selected('ledger').map(a => [a.method,a.request]),[
    ['send',{id:msg.cmd.id,notebook,target:['ledger','flag'],input:flag}]])
  assert.deepEqual(native.filter(n => n.notebook === notebook),[
    {kind:'send',id:msg.cmd.id,notebook,name:'flag',input:flag}])
}

try {
  cpSync(join(original,folder),join(root,folder),{recursive:true})
  process.env.FABSH_LAB_ROOT = root
  await trial(true)
  await trial(false)
} finally {
  process.env.FABSH_LAB_ROOT = original
  rmSync(root,{recursive:true,force:true})
}
