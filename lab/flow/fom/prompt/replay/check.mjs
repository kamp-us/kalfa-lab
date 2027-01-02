import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Effect } from 'effect'
import { open as realOpen } from '@kalfa/program/lab'
import { applied } from './observer.mjs'
export * from '@kalfa/program/lab'

const [mode, room, cut] = process.argv.slice(2)
const path = './exports/mix.wav'
const first = {id:7, text:`${path}: first`}
const second = {id:8, text:`${path}: second`}

// Count client attempts, not recover lookups. Kill before even constructing
// the real operation effect; the parent independently checks the saved id.
export function open(program, ...args) {
  const real = realOpen(program, ...args)
  const operation = {Watch:'scan', Brief:'review', Listener:'receive'}[program.name]
  if (!operation) return real
  return Effect.map(real, host => ({...host, client(id) {
    const client = host.client(id)
    return {...client, operations:{...client.operations, [operation](input) {
      appendFileSync(join(room,'attempts'), JSON.stringify({operation,id,input}) + '\n')
      if (operation === cut) process.kill(process.pid, 'SIGKILL')
      return client.operations[operation](input)
    }}}
  }}))
}

async function worker() {
  registerHooks({resolve(specifier, context, next) {
    return specifier === '@kalfa/program/lab' ? {url:import.meta.url, shortCircuit:true} : next(specifier, context)
  }})
  const {live} = await import('../live.mjs')
  const {PendingDelivery} = await import('../../demo/session.mjs')
  const script = fileURLToPath(new URL('../../remind/remind.fab', import.meta.url))
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const submit = yield* live(room, script)
    const line = text => Effect.promise(() => submit({op:'line',text}))
    const save = note => line(`@mine:save --text "${note.text}"`)
    if (cut) {
      assert.equal((yield* line('remind with { book: @mine } as today')).kind,'started')
      assert.deepEqual(yield* save(first), {kind:'saved',book:'mine',...first})
      yield* Effect.promise(() => submit({op:'scan',path}))
      assert.fail('missed interruption')
    }
    if (mode === 'next') {
      yield* Effect.promise(() => assert.rejects(submit({op:'scan',path}), PendingDelivery))
      assert.deepEqual(yield* save(second), {kind:'saved',book:'mine',...second})
    }
    assert.deepEqual(yield* line('@mine:search --text "mix"'),
      {kind:'found',book:'mine',notes:mode === 'next' ? [first,second] : [first]})
  })))
}

async function check(target) {
  const {Watch, Brief} = await import('../../composition/plan.mjs')
  const {Listener, log, read} = await import('../../composition/programs.mjs')
  const dir = mkdtempSync(join(tmpdir(),'remind-uncertain-'))
  const reviewing = target === 'review'
  let original
  try {
    for (const phase of ['start','reopen','next']) {
      const args = [import.meta.filename,phase,dir]
      if (phase === 'start') args.push(target)
      const child = spawnSync(process.execPath,args,{encoding:'utf8',timeout:15000,killSignal:'SIGKILL'})
      if (child.error) throw child.error
      assert.equal(child.signal ?? child.status, phase === 'start' ? 'SIGKILL' : 0, child.stderr)
      if (phase !== 'start') assert.equal(child.stdout.trim(), phase, child.stderr)
      const attempts = readFileSync(join(dir,'attempts'),'utf8').trim().split('\n').map(s => JSON.parse(s))
      assert.deepEqual(attempts.map(a => a.operation), reviewing ? ['scan','review'] : ['scan','review','receive'])
      const watch = applied(await log(dir,'instances/files',Watch))
      const brief = await log(dir,'instances/report',Brief)
      const listener = await log(dir,'listener',Listener)
      assert.equal(watch.length,1)
      const scan = watch[0].cmd.input
      assert.equal(scan.path,path)
      assert.deepEqual(attempts[0].input,scan)
      assert.deepEqual(attempts[1].input,{...scan,notes:[first]})
      assert.equal(applied(brief).length,reviewing ? 0 : 1)
      assert.equal(applied(listener).length,0)
      if (!reviewing) {
        const [review] = applied(brief)
        assert.equal(review.cmd.id,attempts[1].id)
        assert.deepEqual(review.value.events,[{_tag:'event',name:'reported',data:attempts[2].input}])
      }
      const progress = read(dir,'progress.json')
      const {id,input} = attempts.at(-1)
      assert.ok(id)
      const notebook = (reviewing ? brief : listener)[0].state.notebook
      if (reviewing) {
        const waiting = progress.filter(([,state]) => state.kind === 'waiting')
        assert.equal(waiting.length,1)
        assert.deepEqual(waiting[0][1].request,{id,input,notebook,target:['report','review']})
      } else {
        const forward = progress.filter(([key]) => JSON.parse(key)[0] === 'forward')
        assert.equal(forward.length,1)
        assert.deepEqual(forward[0][1],{id,input,notebook,retry:false})
      }
      original ??= {progress,attempts}
      assert.deepEqual({progress,attempts},original)
    }
    console.log(`before ${target}: two reopens, no resend or second scan; direct calls available`)
  } finally {
    rmSync(dir,{recursive:true,force:true})
  }
}

// Let this module finish loading before live imports it as the lab facade.
if (mode) worker().then(() => console.log(mode)).catch(error => { console.error(error); process.exitCode = 1 })
else {
  await check('review')
  await check('receive')
}
