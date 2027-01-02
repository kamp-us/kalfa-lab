// Run in the packed consumer with FABSH_LAB_ROOT pointing at the Lab checkout.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

// Only the server imports this hook. Like receive/observe.mjs, count even
// cached attempts. Cut on the real client's success, before returning it to
// the forwarding adapter, not in the handler or the downstream verifier.
function observe(dir, cut) {
  const host = new URL('../../host.ts', import.meta.url).href
  globalThis.record = event => appendFileSync(join(dir,'attempts'), JSON.stringify(event)+'\n')
  globalThis.received = (request, reply) => {
    if (cut) {
      globalThis.record({committed:request, reply})
      process.kill(process.pid, 'SIGKILL')
    }
  }
  registerHooks({load(url, context, next) {
    const result = next(url, context)
    if (url !== host) return result
    const target = 'return client.operations[name]!(input)'
    const source = String(result.source)
    assert.equal(source.split(target).length, 2)
    return {...result, source:source.replace(target, `return Effect.gen(function* () {
      globalThis.record({method:kind, notebook, request:id, operation:name, input})
      const reply = yield* client.operations[name]!(input)
      if (kind === 'send' && program.name === 'Feedback' && name === 'receive')
        globalThis.received(id, reply)
      return reply
    })`)}
  }})
}

const start = 'overnight --repository lab --intent fix --scope src as night'
const receive = '@night:receive --id 41 --url local/41 --revision rev-41 --body "Check this"'
const input = {id:'41', url:'local/41', revision:'rev-41', body:'Check this'}
const reply = {kind:'success', value:true}
const review = {revision:'rev-41', problem:'Check this', intent:'fix', scope:'src'}
const proposal = {repository:'lab', ...review, patch:'Sample edit for lab@rev-41: Check this'}
const finding = {proposal, verdict:'verified', evidence:'sample check'}
const event = {_tag:'event', name:'commented', data:{repository:'lab', ...input}}

async function test(dir) {
  const {log} = await import('../composition/programs.mjs')
  const script = join(process.env.FABSH_LAB_ROOT, 'examples/overnight/configured/overnight.fab')
  const prompt = join(import.meta.dirname,'../prompt')
  const prior = new Map(), expected = []
  let child, closed
  async function open(cut = false) {
    const hook = import.meta.url + (cut ? '?cut' : '?observe')
    child = spawn(process.execPath, ['--import', hook, join(prompt,'serve.mjs'), dir, script], {
      stdio:['ignore','pipe','inherit'],
      timeout:30000, killSignal:'SIGKILL',
    })
    closed = once(child,'close')
    const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]()
    assert.equal((await lines.next()).value, 'ready') // reopen drains pending events before ready
  }
  function client(text, lost = false) {
    const args = text ? [] : ['--answers','--all']
    const result = spawnSync(process.execPath, [join(prompt,'client.mjs'), dir, ...args], {
      input:text ? text+'\n' : '', encoding:'utf8', timeout:15000,
    })
    if (result.error) throw result.error
    assert.equal(result.status, lost ? 1 : 0, result.stderr)
    if (!lost) return JSON.parse(result.stdout)
    assert.match(result.stderr, /Lost the room before receiving an answer/)
    assert.equal(result.stdout, '')
  }

  // Derive identities from each original notebook, not calls.json or the
  // answer being checked. Require every successful step to be applied.
  async function snapshot(count, drained) {
    const notebooks = new Set()
    async function steps(path, name, operation, input, reply, events, length) {
      const rows = await log(dir, path, {name})
      const before = prior.get(name) ?? []
      assert.deepEqual(rows.slice(0,before.length), before, name)
      prior.set(name, rows)
      const {args, notebook} = rows[0].state
      assert.deepEqual(args, {repository:'lab'})
      assert.ok(typeof notebook === 'string' && notebook)
      notebooks.add(notebook)
      const applied = new Set(rows.filter(r => r._tag === 'applied').map(r => r.sourceId))
      const answers = rows.filter(r => r._tag === 'message' && r.msg._tag === 'step_ok')
      assert.equal(answers.length, length, name)
      // A commented occurrence is identified by notebook, step ID and event index.
      assert.equal(new Set(answers.map(row => row.id)).size, length, name)
      return answers.map(({id, msg:{cmd, value}}) => {
        assert.ok(applied.has(id))
        assert.deepEqual([cmd.operation, cmd.input, value.reply, value.events], [operation, input, reply, events])
        assert.ok(typeof cmd.id === 'string' && cmd.id)
        return {method:'send', notebook, request:cmd.id, operation, input}
      })
    }
    const sends = await steps('instances/pr','Feedback','receive',input,true,[event],count)
    const patches = await steps('children/repair/instances/tool','Patcher','propose',review,proposal,[],drained)
    const checks = await steps('instances/verifier','Checks','verify',proposal,finding,[],drained)
    assert.equal(notebooks.size, 3)
    for (const calls of [sends, patches, checks]) assert.equal(new Set(calls.map(c => c.request)).size, calls.length)
    return {sends, patches, checks}
  }
  function traffic(...batch) {
    expected.push(...batch)
    const lines = readFileSync(join(dir,'attempts'),'utf8').trim().split('\n')
    assert.deepEqual(lines.map(line => JSON.parse(line)), expected)
  }
  function lookups(sends, rows) {
    assert.deepEqual(rows, sends.map(({request}) => ({actor:'night', operation:'receive', request, input, reply})))
    return sends.map(send => ({...send, method:'lookup'}))
  }

  try {
    await open(true)
    assert.deepEqual(client(start), {kind:'started', alias:'night'})
    client(receive, true)
    assert.deepEqual(await closed, [null,'SIGKILL'])
    const {sends} = await snapshot(1,0)
    traffic(sends[0], {committed:sends[0].request, reply:true})

    await open()
    const {patches, checks} = await snapshot(1,1)
    traffic(patches[0], checks[0])
    traffic(...lookups(sends, client()))
    await snapshot(1,1)
    child.kill('SIGTERM')
    assert.deepEqual(await closed, [0,null])

    await open()
    await snapshot(1,1)
    traffic()
    traffic(...lookups(sends, client()))
    await snapshot(1,1)
    assert.deepEqual(client(receive), reply)
    // The live ack precedes dispatch. --answers runs behind that dispatch
    // on the same writer, so both journals and attempts must now be complete.
    const rows = client()
    const next = await snapshot(2,2)
    traffic(next.sends[1], next.patches[1], next.checks[1], ...lookups(next.sends, rows))
    child.kill('SIGTERM')
    assert.deepEqual(await closed, [0,null])
    traffic()
    console.log('SIGKILL after receive commit, no reply; two reopens, one delivery; identical fresh receive delivered separately')
  } finally {
    if (child?.kill('SIGKILL')) await closed
  }
}

const mode = new URL(import.meta.url).search
if (mode === '?cut' || mode === '?observe') {
  observe(process.argv[2], mode === '?cut')
} else {
  const dir = mkdtempSync(join(tmpdir(),'receive-cut-'))
  try { await test(dir) }
  finally { rmSync(dir, {recursive:true, force:true}) }
}
