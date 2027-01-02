import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Effect } from 'effect'
import { open as realOpen } from '@kalfa/program/lab'
import { applied } from '../replay/observer.mjs'
export * from '@kalfa/program/lab'

const [root, phase, cut] = process.argv.slice(2)
const route = 'on @mine#saved -> @inbox:notify'
const note = id => ({id, text:`take-${id}`})
const record = row => appendFileSync(join(root,'witness'), JSON.stringify(row) + '\n')
const rows = dir => readFileSync(join(dir,'witness'),'utf8').trim().split('\n').map(s => JSON.parse(s))

// Intercept execution, not handler entry: even a cached client call is a send.
// The real host completes, but the caller never gets the result at either cut.
export function open(program, ...args) {
  const real = realOpen(program,...args)
  const operation = {Notes:'save', Inbox:'notify'}[program.name]
  if (!operation) return real
  return Effect.map(real, host => ({...host, client(request) {
    const client = host.client(request)
    return {...client, operations:{...client.operations, [operation](input) {
      return Effect.gen(function* () {
        if (operation === 'notify') record({send:request,input})
        const reply = yield* client.operations[operation](input)
        if (operation === cut && input.text === note(8).text) {
          record({cut,request})
          process.kill(process.pid,'SIGKILL')
          return yield* Effect.never
        }
        return reply
      })
    }}}
  }}))
}

async function worker() {
  registerHooks({resolve(specifier, context, next) {
    return specifier === '@kalfa/program/lab' ? {url:import.meta.url,shortCircuit:true} : next(specifier,context)
  }})
  const {live} = await import('../live.mjs')
  const script = fileURLToPath(new URL('../../remind/remind.fab',import.meta.url))
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const submit = yield* live(join(root,'room'),script)
    const call = (text,op = 'line') => Effect.promise(() => submit({op,text}))
    const save = id => call(`@mine:save --text ${note(id).text}`)
    if (cut) {
      assert.deepEqual(yield* save(7),{kind:'saved',book:'mine',...note(7)})
      const connection = yield* call(route)
      assert.equal(connection.kind,'connected')
      assert.ok(connection.id)
      record(connection)
      yield* save(8)
      assert.fail('missed cut')
    }
    // Read before repeating the line: reopening itself must catch up.
    const before = yield* call('@inbox#received','history')
    assert.deepEqual(yield* call(route),{kind:'present',id:rows(root)[0].id,author:'local user'})
    assert.deepEqual(yield* call('@inbox#received','history'),before)
    if (phase === 'next') assert.deepEqual(yield* save(9),{kind:'saved',book:'mine',...note(9)})
    record({before,received:yield* call('@inbox#received','history'),saved:yield* call('@mine#saved','history')})
  })))
}

async function check(target) {
  const {log} = await import('../../composition/programs.mjs')
  const dir = mkdtempSync(join(tmpdir(),'subscription-')), room = join(dir,'room')
  mkdirSync(room)
  try {
    function run(phase) {
      const args = [import.meta.filename,dir,phase]
      if (phase === 'cut') args.push(target)
      const child = spawnSync(process.execPath,args,
        {encoding:'utf8',timeout:15000,killSignal:'SIGKILL'})
      if (child.error) throw child.error
      assert.equal(child.signal ?? child.status,phase === 'cut' ? 'SIGKILL' : 0,child.stderr)
    }
    function sends(ids) {
      const attempts = rows(dir).filter(row => 'input' in row)
      assert.deepEqual(attempts.map(a => a.input),ids.map(note))
      assert.ok(attempts.every(a => a.send))
      assert.equal(new Set(attempts.map(a => a.send)).size,ids.length)
    }
    run('cut')
    const saved = applied(await log(room,'mine',{name:'Notes'}))
    const received = applied(await log(room,'inbox',{name:'Inbox'}))
    const delivered = target === 'notify' ? [8] : []
    sends(delivered)
    assert.deepEqual(saved.flatMap(s => s.value.events),[7,8].map(id => ({_tag:'event',name:'saved',data:note(id)})))
    assert.deepEqual(received.flatMap(s => s.value.events),delivered.map(id => ({_tag:'event',name:'received',data:note(id)})))
    const interrupted = target === 'notify' ? received[0] : saved[1]
    assert.deepEqual(rows(dir).at(-1),{cut:target,request:interrupted.cmd.id})

    run('reopen')
    sends([8])
    const first = rows(dir).at(-1)
    assert.deepEqual(first.before,first.received)
    run('next')
    sends([8,9])
    const last = rows(dir).at(-1)
    assert.deepEqual(last.before,first.received)
    for (const [actor,name,ids] of [['mine','saved',[7,8,9]],['inbox','received',[8,9]]]) {
      const {events} = last[name]
      assert.deepEqual(events.map(e => e.data),ids.map(note))
      assert.ok(events.every(e => e.id))
      assert.equal(new Set(events.map(e => e.id)).size,ids.length)
      assert.deepEqual(last[name],{kind:'history',actor,name,events})
      assert.deepEqual(first[name],{...last[name],events:events.slice(0,-1)})
    }
    console.log(`after ${target}: two reopens, no resend, public Inbox history 8 then 9`)
  } finally { rmSync(dir,{recursive:true,force:true}) }
}

// Finish loading this facade before live imports it in the worker.
if (root) worker().catch(error => { console.error(error); process.exitCode = 1 })
else for (const target of ['save','notify']) await check(target)
