// Packed consumer, FABSH_LAB_ROOT points at the Lab checkout.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const root = process.env.FABSH_LAB_ROOT
const script = join(root, 'examples/overnight/configured/review.fab')
const start = 'review as desk', started = {kind:'started', alias:'desk'}
const submit = '@desk:submit --id 41 --url local/41 --revision abc --body "Fix this"'
const input = {id:'41', url:'local/41', revision:'abc', body:'Fix this'}
const review = {revision:'abc', problem:'Fix this', intent:'fix', scope:'src'}
const proposal = {repository:'ink', ...review, patch:'Sample edit for ink@abc: Fix this'}
const reply = {kind:'success', value:true}

async function live(dir) {
  const {launch, limit} = await import('../receive/subject.mjs')
  const trace = {attempts:[], proposals:[], completed:0}
  const server = launch(root, dir, script, trace)
  try {
    await limit(server.connect(), 'room startup')
    assert.deepEqual((await server.command({op:'line', text:start})).reply, started)
    const result = await server.command({op:'line', text:submit})
    assert.deepEqual(result, {reply, atGate:{reply, completed:0}})
    assert.deepEqual(trace.proposals, [proposal])
    assert.equal(trace.completed, 1)
    await server.stop()
  } catch (error) {
    await server.stop(true)
    throw error
  }
}

// Like receive/crash, count cached attempts too. Persist synchronously: IPC
// can lose the very last attempt when we kill the writer inside the call.
function observe(dir, cut) {
  const host = new URL('../../host.ts', import.meta.url).href
  globalThis.record = row => appendFileSync(join(dir,'attempts'), JSON.stringify(row)+'\n')
  registerHooks({load(url, context, next) {
    const result = next(url, context)
    if (url !== host) return result
    const source = String(result.source), call = 'return client.operations[name]!(input)'
    assert.equal(source.split(call).length, 2)
    return {...result, source:source.replace(call, `return Effect.gen(function* () {
      globalThis.record({method:kind, notebook, request:id, operation:name, input})
      const reply = yield* client.operations[name]!(input)
      if (${cut} && kind === 'send' && program.name === 'Feedback' && name === 'receive') {
        globalThis.record({committed:id, reply})
        process.kill(process.pid, 'SIGKILL')
      }
      return reply
    })`)}
  }})
}

async function crash(dir) {
  const {log, read} = await import('../composition/programs.mjs')
  const prompt = join(import.meta.dirname,'../prompt')
  const expected = [], prior = new Map()
  function traffic(...rows) {
    expected.push(...rows)
    const lines = readFileSync(join(dir,'attempts'),'utf8').trim().split('\n')
    assert.deepEqual(lines.map(line => JSON.parse(line)), expected)
  }
  // Derive the inner request and original notebook from the committed step,
  // independently of the outer receipt and of any subsequent lookup.
  async function step(path, name, operation, input, count, events = []) {
    const rows = await log(dir, `children/night/${path}`, {name})
    const before = prior.get(name) ?? []
    assert.deepEqual(rows.slice(0,before.length), before)
    prior.set(name, rows)
    const answers = rows.filter(r => r._tag === 'message' && r.msg._tag === 'step_ok')
    assert.equal(answers.length, count, name)
    if (!count) return
    const {id, msg:{cmd, value}} = answers[0]
    assert.ok(rows.some(r => r._tag === 'applied' && r.sourceId === id))
    assert.deepEqual([cmd.operation, cmd.input, value.events], [operation, input, events])
    if (name === 'Feedback') assert.equal(value.reply, true)
    return {method:'send', notebook:rows[0].state.notebook, request:cmd.id, operation, input}
  }
  async function snapshot(drained) {
    const event = {_tag:'event', name:'commented', data:{repository:'ink', ...input}}
    return [await step('instances/pr','Feedback','receive',input,1,[event]),
      await step('children/repair/instances/tool','Patcher','propose',review,drained),
      await step('instances/verifier','Checks','verify',proposal,drained)]
  }
  function client(text) {
    const args = text ? [] : ['--answers','--all']
    const result = spawnSync(process.execPath, [join(prompt,'client.mjs'), dir, ...args], {
      input:text ? text+'\n' : '', encoding:'utf8', timeout:15000,
    })
    if (result.error) throw result.error
    if (text === submit) {
      assert.equal(result.status, 1, result.stderr)
      assert.equal(result.stdout, '')
      return assert.match(result.stderr, /Lost the room before receiving an answer/)
    }
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  let outer, send
  for (const phase of ['cut','recover','reopen']) {
    const child = spawn(process.execPath, ['--import', import.meta.url+'?'+phase,
      join(prompt,'serve.mjs'), dir, script], {stdio:['ignore','pipe','inherit'], timeout:30000, killSignal:'SIGKILL'})
    const closed = once(child,'close')
    try {
      const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]()
      assert.equal((await lines.next()).value, 'ready')
      if (phase === 'cut') {
        assert.deepEqual(client(start), started)
        client(submit)
        assert.deepEqual(await closed, [null,'SIGKILL'])
        outer = read(dir,'calls.json')[0].request
        assert.ok(typeof outer === 'string' && outer)
        send = (await snapshot(0))[0]
        assert.ok(typeof send.request === 'string' && send.request)
        traffic(send, {committed:send.request, reply:true})
        continue
      }
      const [, patch, check] = await snapshot(1)
      if (phase === 'recover') traffic(patch, check)
      else traffic()
      assert.deepEqual(client(), [{actor:'desk', operation:'submit', request:outer, input, reply}])
      child.kill('SIGTERM')
      assert.deepEqual(await closed, [0,null])
      traffic({...send, method:'lookup'})
      await snapshot(1)
    } finally { if (child.kill('SIGKILL')) await closed }
  }
}

const mode = new URL(import.meta.url).search
if (mode) observe(process.argv[2], mode === '?cut')
else {
  const dir = mkdtempSync(join(tmpdir(),'nested-cut-'))
  try {
    await live(join(dir,'live'))
    await crash(join(dir,'crash'))
    console.log('Nested submit answered while verification held; SIGKILL after Feedback commit, two reopens, one delivery')
  } finally { rmSync(dir, {recursive:true, force:true}) }
}
