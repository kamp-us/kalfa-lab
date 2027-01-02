// Paired Overnight: a lookup-only Repair must not starve another child (#98).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const folder = 'examples/overnight/configured'
const input = {id:'41', url:'local/41', revision:'abc', body:'Fix this'}
const review = scope => ({revision:'abc', problem:'Fix this', intent:'fix', scope})
const proposal = {repository:'ink', ...review('docs'), patch:'Sample edit for ink@abc: Fix this'}

async function worker(dir, phase) {
  // An unsent Repair has no receipt, so its lookup never reaches Patcher.
  // Observe that connection itself as well as the actual native calls.
  globalThis.attempt = (method, request) => appendFileSync(join(dir,'attempts'),
    JSON.stringify({method, ...request})+'\n')
  const hooks = new Map([
    ['../engine.ts', ['return target.invoke(method, request)',
      `if (request.target[0] === 'repair') globalThis.attempt(method, request)`]],
    ['../../host.ts', ['return client.operations[name]!(input)',
      `globalThis.attempt(kind, {id, notebook, target:[program.name,name], input})`]],
  ])
  if (phase === 'cut') hooks.set('../prompt/progress.mjs', ['store(history,[...next])',
    `if (dir.endsWith('/children/night') && state.kind === 'waiting' && state.request.target[0] === 'repair')
       process.kill(process.pid, 'SIGKILL')`,true])
  registerHooks({load(url, context, next) {
    const result = next(url, context)
    for (const [file,[anchor,probe,after]] of hooks) {
      if (url !== new URL(file,import.meta.url).href) continue
      const source = String(result.source)
      assert.equal(source.split(anchor).length,2,anchor)
      return {...result,source:source.replace(anchor,after ? anchor+'\n'+probe : probe+'\n'+anchor)}
    }
    return result
  }})
  const {Effect} = await import('effect')
  const {live} = await import('../prompt/live.mjs')
  const path = join(process.env.FABSH_LAB_ROOT,folder,'review.fab')
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const call = yield* live(dir,path)
    if (phase !== 'cut') return // startup alone must drain day
    const line = text => Effect.promise(() => call({op:'line',text}))
    assert.equal((yield* line('review as desk')).kind,'started')
    yield* line('@desk:submit --id 41 --url local/41 --revision abc --body "Fix this"')
    assert.fail('Missed night Repair checkpoint')
  })))
}

async function run(root, first) {
  const {log, read} = await import('../composition/programs.mjs')
  const {checkpoints} = await import('../../host.ts')
  const path = join(root,folder,'review.fab')
  const pair = readFileSync(path,'utf8').replace('-> @night:receive',`-> @night:receive
  -> { id: $id, url: $url, revision: $revision, body: $body }
  -> @day:receive`)
  // Reverse declarations only. The submit chain still commits night then day.
  writeFileSync(path,first === 'night' ? pair : pair.replace(/^(overnight .* as night)\n(overnight .* as day)$/m,'$2\n$1'))
  const dir = join(root,'room'), prior = new Map()
  async function steps(child, path, name, operation, input) {
    const key = `children/${child}/${path}`
    const rows = await log(dir,key,{name}), before = prior.get(key) ?? []
    assert.deepEqual(rows.slice(0,before.length),before)
    prior.set(key,rows)
    const notebook = rows[0].state.notebook
    const messages = rows.filter(r => r._tag === 'message' && ['step_ok','step_err'].includes(r.msg._tag))
    return messages.map(({id,msg}) => {
      assert.equal(msg._tag,'step_ok')
      assert.equal(rows.filter(r => r._tag === 'applied' && r.sourceId === id).length,1)
      assert.deepEqual([msg.cmd.operation,msg.cmd.input],[operation,input])
      assert.ok(msg.cmd.id && notebook)
      const attempt = {method:'send',id:msg.cmd.id,notebook,target:[name,operation],input}
      return {attempt,events:msg.value.events,event:JSON.stringify([notebook,id,0])}
    })
  }
  const repair = child => join(dir,'children',child,'children/repair')
  const receipts = child => checkpoints(join(repair(child),'receipts'))
  const expected = [], counts = []
  let waiting, completed
  for (const phase of ['cut','reopen1','reopen2']) {
    const child = spawnSync(process.execPath,[fileURLToPath(import.meta.url),dir,phase],{
      env:{...process.env,FABSH_LAB_ROOT:root},encoding:'utf8',timeout:30000,killSignal:'SIGKILL',
    })
    if (child.error) throw child.error
    assert.deepEqual([child.status,child.signal],phase === 'cut' ? [null,'SIGKILL'] : [0,null],child.stderr)
    if (phase !== 'cut') {
      assert.match(child.stderr,/@night: Unfinished event @pr#commented/)
      assert.doesNotMatch(child.stderr,/No retry sent/)
    }
    const progress = {}
    for (const alias of ['night','day']) {
      const feedback = await steps(alias,'instances/pr','Feedback','receive',input)
      assert.equal(feedback.length,1)
      const [{attempt,events,event}] = feedback
      assert.deepEqual(events,[{_tag:'event',name:'commented',data:{repository:'ink',...input}}])
      if (phase === 'cut') expected.push(attempt)
      const states = new Map(read(dir,`children/${alias}/progress.json`))
      progress[alias] = {call:states.get(JSON.stringify([event,0])),delivered:states.get(JSON.stringify(['delivered',event]))}
    }
    if (phase === 'cut') {
      waiting = progress.night.call
      assert.equal(waiting.kind,'waiting')
      const {id,notebook,target,input} = waiting.request
      assert.ok(id && notebook)
      assert.deepEqual([notebook,target,input],[checkpoints(repair('night')).load('identity'),['repair','propose'],review('src')])
    } else expected.push({method:'lookup',...waiting.request})
    assert.deepEqual(progress.night,{call:waiting,delivered:undefined})
    assert.equal(receipts('night').load(waiting.request.id),undefined)
    const patches = alias => steps(alias,'children/repair/instances/tool','Patcher','propose',review(alias === 'day' ? 'docs' : 'src'))
    const checks = alias => steps(alias,'instances/verifier','Checks','verify',proposal)
    assert.deepEqual(await patches('night'),[])
    assert.deepEqual(await checks('night'),[])
    const patch = await patches('day'), check = await checks('day')
    const traffic = readFileSync(join(dir,'attempts'),'utf8').trim().split('\n').map(line => JSON.parse(line))
    if (patch.length && !completed) {
      assert.equal(check.length,1,'day proposal not verified')
      const send = traffic[expected.length]
      assert.ok(send.id && send.id !== waiting.request.id)
      const {caller,final} = receipts('day').load(send.id)
      assert.deepEqual(send,{method:'send',...caller})
      assert.deepEqual([caller.target,caller.notebook,caller.input],[['repair','propose'],checkpoints(repair('day')).load('identity'),review('docs')])
      assert.deepEqual({...final,method:'send'},{...patch[0].attempt,target:['tool','propose']})
      expected.push(send,patch[0].attempt,check[0].attempt)
      completed = true
    }
    assert.deepEqual(traffic,expected)
    if (completed) assert.deepEqual(progress.day,{call:{kind:'done'},delivered:true})
    counts.push([patch.length,check.length])
    console.log(`${first} first ${phase}: Feedback=1+1 night=${waiting.request.id} lookups=${traffic.filter(a => a.method === 'lookup').length} sends=0 day propose/verify=${counts.at(-1).join('/')}`)
  }
  return counts
}

if (process.argv[2]) await worker(process.argv[2],process.argv[3])
else {
  const results = {}
  for (const first of ['day','night']) {
    const root = mkdtempSync(join(import.meta.dirname,'.isolation-'))
    try {
      cpSync(join(process.env.FABSH_LAB_ROOT,folder),join(root,folder),{recursive:true})
      results[first] = await run(root,first)
    } finally { rmSync(root,{recursive:true,force:true}) }
  }
  assert.deepEqual(results.day,[[1,1],[1,1],[1,1]],'day-first control')
  assert.deepEqual(results.night,[[0,0],[1,1],[1,1]],'waiting night starved day on reopen')
}
