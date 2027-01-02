// Like nested/crash, but cut on either side of the child's final checkpoint.
// The native answer is already public. Neither cut may lose the parent's reaction.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const prompt = join(import.meta.dirname,'../prompt')
const progress = 'children/night/progress.json'
const submit = '@desk:submit --id 41 --url local/41 --revision abc --body "Fix 41"'
const input = {id:'41', url:'local/41', revision:'abc', body:'Fix 41'}
const reply = {kind:'success', value:true}
const review = {revision:'abc', problem:'Fix 41', intent:'fix', scope:'src'}
const proposal = {repository:'ink', ...review, patch:'Sample edit for ink@abc: Fix 41'}
const finding = {proposal, verdict:'verified', evidence:'sample check'}
const data = {commentId:'41', evidence:'sample check'}
const flag = {commentId:'41', reason:'sample check'}
const event = (name,data) => [{_tag:'event',name,data}]
const lookup = send => ({...send, method:'lookup'})
function identity(id) { assert.ok(typeof id === 'string' && id.length) }

function observe(dir, cut) {
  // Record attempts synchronously, including cached sends that leave no new application.
  globalThis.record = row => appendFileSync(join(dir,'attempts'),JSON.stringify(row)+'\n')
  globalThis.interrupt = (history,key,state) => {
    if (history !== join(dir,progress) || state.emission?.name !== 'reviewed' || !state.emission.final) return
    writeFileSync(join(dir,'cut.json'),JSON.stringify({key,state}),{flag:'wx'})
    process.kill(process.pid,'SIGKILL')
  }
  const host = new URL('../../host.ts',import.meta.url).href
  const save = new URL('../prompt/progress.mjs',import.meta.url).href
  registerHooks({load(url,context,next) {
    const result = next(url,context)
    if (url !== host && !(url === save && cut)) return result
    const source = String(result.source)
    const match = url === host ? 'return client.operations[name]!(input)' : 'store(history,[...next])'
    assert.equal(source.split(match).length,2)
    const stop = 'globalThis.interrupt(history,key,state)'
    const replacement = url === host ? `return Effect.gen(function* () {
      globalThis.record({method:kind, notebook, request:id, operation:name, input})
      return yield* client.operations[name]!(input)
    })` : cut === 'before' ? `${stop}; ${match}` : `${match}; ${stop}`
    return {...result, source:source.replace(match,replacement)}
  }})
}

async function trial(dir, cut) {
  const {log, read} = await import('../composition/programs.mjs')
  const script = join(process.env.FABSH_LAB_ROOT,'examples/overnight/configured/follow.fab')
  const prior = new Map(), expected = []
  function traffic(...rows) {
    expected.push(...rows)
    const lines = readFileSync(join(dir,'attempts'),'utf8').trim().split('\n')
    assert.deepEqual(lines.map(line => JSON.parse(line)),expected)
  }
  function client(text,...args) {
    const result = spawnSync(process.execPath,[join(prompt,'client.mjs'),dir,...args],{
      input:text+'\n', encoding:'utf8', timeout:15000,
    })
    if (result.error) throw result.error
    assert.equal(result.status,0,result.stderr)
    return JSON.parse(result.stdout)
  }
  async function applied(path,name,operation,input,reply,events = [],count = 1) {
    const rows = await log(dir,path,{name}), before = prior.get(path) ?? []
    assert.deepEqual(rows.slice(0,before.length),before)
    prior.set(path,rows)
    assert.equal(rows[0]._tag,'birth')
    const results = rows.filter(r => r._tag === 'message' && ['step_ok','step_err'].includes(r.msg._tag))
    assert.equal(results.length,count,operation)
    if (!count) return
    const [{id,msg}] = results
    assert.equal(rows.filter(r => r._tag === 'applied' && r.sourceId === id).length,1)
    assert.equal(msg._tag,'step_ok')
    assert.deepEqual([msg.cmd.operation,msg.cmd.input,msg.value.reply,msg.value.events],[operation,input,reply,events])
    identity(msg.cmd.id)
    return {method:'send', notebook:rows[0].state.notebook, request:msg.cmd.id, operation, input}
  }
  async function snapshot(delivered) {
    return [await applied('children/night/instances/pr','Feedback','receive',input,true,event('commented',{repository:'ink',...input})),
      await applied('children/night/children/repair/instances/tool','Patcher','propose',review,proposal),
      await applied('children/night/instances/verifier','Checks','verify',proposal,finding),
      await applied('instances/ledger','Feedback','flag',flag,true,event('flagged',flag),delivered)]
  }
  let request, key, committed
  function checkpoint() {
    const entries = read(dir,progress)
    const state = new Map(entries).get(key)
    assert.deepEqual(entries.filter(([,s]) => s.emission),[[key,state]])
    identity(state.emission.id)
    committed ??= {kind:'done',emission:{id:state.emission.id,name:'reviewed',data,final:true}}
    assert.deepEqual(state,committed)
  }
  for (const phase of [cut,'recover','reopen']) {
    const child = spawn(process.execPath,['--import',import.meta.url+'?'+phase,join(prompt,'serve.mjs'),dir,script],
      {stdio:['ignore','pipe','inherit'],timeout:30000,killSignal:'SIGKILL'})
    const closed = once(child,'close')
    try {
      const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]()
      assert.equal((await lines.next()).value,'ready')
      if (phase === cut) {
        assert.deepEqual(client('follow as desk'),{kind:'started',alias:'desk'})
        assert.deepEqual(client(submit),reply)
        assert.deepEqual(await closed,[null,'SIGKILL'])
        request = read(dir,'calls.json')[0].request
        identity(request)
        const [receive,patch,verify] = await snapshot(0)
        traffic(receive,patch,verify)
        const marker = read(dir,'cut.json')
        key = marker.key
        identity(marker.state.emission.id)
        assert.deepEqual(marker.state,{kind:'done',emission:{id:marker.state.emission.id,name:'reviewed',data,final:true}})
        if (cut === 'before') {
          const saved = new Map(read(dir,progress))
          assert.ok(![...saved.values()].some(s => s.emission))
          assert.equal(saved.get(key).kind,'waiting')
          assert.equal(saved.get(key).request.id,verify.request)
        } else {
          committed = marker.state
          checkpoint()
        }
        continue
      }
      const [receive,,verify,record] = await snapshot(1)
      assert.notEqual(receive.notebook,record.notebook)
      if (phase === 'recover') traffic(...(cut === 'before' ? [lookup(verify)] : []),record)
      else traffic()
      checkpoint()
      const inspect = () => client('','--history','@desk#reviewed')
      const history = {kind:'history',actor:'desk',name:'reviewed',events:[{id:committed.emission.id,data}]}
      assert.deepEqual(inspect(),history)
      const late = client(phase === 'recover' ? submit : submit.replaceAll('41','42'))
      assert.equal(late.kind,'error')
      assert.match(late.message,/ended/i)
      traffic()
      assert.deepEqual(client('','--answers','--all'),[{actor:'desk',operation:'submit',request,input,reply}])
      traffic(lookup(receive))
      assert.deepEqual(inspect(),history)
      child.kill('SIGTERM')
      assert.deepEqual(await closed,[0,null])
      traffic()
      checkpoint()
      await snapshot(1)
    } finally { if (child.kill('SIGKILL')) await closed }
  }
}

const mode = new URL(import.meta.url).search.slice(1)
if (mode) observe(process.argv[2],['before','after'].includes(mode) && mode)
else {
  for (const cut of ['before','after']) {
    const dir = mkdtempSync(join(tmpdir(),'finality-'))
    try { await trial(dir,cut) } finally { rmSync(dir,{recursive:true,force:true}) }
  }
  console.log('SIGKILL before and after child finality, two reopens each: one parent flag, old answer, late calls refused')
}
