import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Effect } from 'effect'
import { live } from '../live.mjs'
import { Listener, log } from '../../composition/programs.mjs'
import { applied } from './observer.mjs'

const dir = mkdtempSync(join(tmpdir(),'room-history-'))
const job = join(dir,'job.json'), history = join(dir,'progress.json')
const script = resolve(import.meta.dirname,'../../remind/remind.fab')
const enter = work => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const submit = yield* live(dir,script)
  if (work) yield* Effect.promise(() => work(submit))
})))
const inbox = async () => applied(await log(dir,'listener',Listener)).map(step => step.cmd.input)
try {
  await enter(async submit => {
    assert.equal((await submit({op:'line',text:'remind with { book: @mine } as today'})).kind,'started')
    assert.equal((await submit({op:'scan',path:'./exports/mix.wav'})).reports.length,1)
  })
  const initial = await inbox()
  assert.equal(initial.length,1)
  const progress = JSON.parse(readFileSync(history,'utf8'))
  // A completed pre-upgrade job has no member IDs or forwarding request.
  // Before the old delivery marker it is unsafe to assume no delivery.
  const {file,caller} = JSON.parse(readFileSync(job,'utf8'))
  const old = progress.filter(([key]) => JSON.parse(key)[0] !== 'forward')
  writeFileSync(job,JSON.stringify({file,caller}))
  writeFileSync(history,JSON.stringify(old.slice(0,-1)))
  await assert.rejects(enter(),/Unconfirmed event from an older job/)
  assert.deepEqual(await inbox(),initial)
  writeFileSync(history,JSON.stringify(old))
  await enter()
  assert.ok(JSON.parse(readFileSync(job,'utf8')).members)
  assert.deepEqual(await inbox(),initial)
  renameSync(history,history+'.saved')
  await assert.rejects(enter(),/Missing delivery progress/)
  renameSync(history+'.saved',history)
  for (const name of ['instances/files','instances/report','listener']) {
    const path = join(dir,name)
    renameSync(path,path+'.original')
    await assert.rejects(enter(),/Missing history/)
    renameSync(path,path+'.replacement')
    renameSync(path+'.original',path)
    await enter()
    assert.deepEqual(await inbox(),initial)
  }
  console.log('Completed old job reopened. Unconfirmed legacy delivery, missing progress and replaced local journals refused.')
} finally { rmSync(dir,{recursive:true,force:true}) }
