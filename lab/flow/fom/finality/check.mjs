import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'
import { live } from '../prompt/live.mjs'
import { log } from '../composition/programs.mjs'

const original = process.env.FABSH_LAB_ROOT
const root = mkdtempSync(join(tmpdir(),'endings-'))
const folder = 'examples/overnight/configured'
const path = name => join(root,folder,name+'.fab')
cpSync(join(original,folder),join(root,folder),{recursive:true})
process.env.FABSH_LAB_ROOT = root
const source = readFileSync(path('once'),'utf8')
const parent = readFileSync(path('follow'),'utf8')
const line = text => ({op:'line',text})
const history = (event='reviewed') => ({op:'history',text:`@desk#${event}`})
const submit = (id,verb='submit') => line(`@desk:${verb} --id ${id} --url here --revision rev${id} --body fix`)
const answers = {op:'answers',all:true}
const ok = {kind:'success',value:true}
const start = line('follow as desk')
const open = (dir,name,fn) => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const call = yield* live(dir,path(name))
  yield* Effect.promise(() => fn(call))
})))
async function applied(dir,file,name) {
  const rows = await log(dir,file,{name})
  const applied = new Set(rows.filter(x => x._tag === 'applied').map(x => x.sourceId))
  return rows.filter(x => applied.has(x.id) && x.msg?._tag === 'step_ok').map(x => x.msg.cmd.input)
}

try {
  const bad = mkdtempSync(join(root,'bad-'))
  await open(bad,'follow',async call => {
    for (const [token,expected] of [['#reviewed','17:15'],['\n\n  #reviewed','19:3']]) {
      writeFileSync(path('once'),source.replace('#reviewed!',token))
      const error = await call(start)
      assert.equal(error.kind,'error')
      assert.ok(error.message.includes(`once.fab:${expected}: #reviewed does not match reviewed!`),error.message)
      assert.match(error.message,/Emit #reviewed! here/)
      for (const file of ['children','job.json','instances']) assert.ok(!existsSync(join(bad,file)))
    }
    writeFileSync(path('once'),source)
    assert.equal((await call(start)).kind,'started')
    assert.deepEqual(await call(submit(43)),ok)
    assert.equal((await call(submit(44))).kind,'error')
  })

  // Emitting in a directly mounted script ends that instance, not the room.
  const direct = mkdtempSync(join(root,'direct-'))
  await open(direct,'once',async call => {
    const command = 'once --repository ink --intent fix --scope src as desk'
    assert.equal((await call(line(command))).kind,'started')
    assert.deepEqual(await call(submit(43,'receive')),ok)
    assert.deepEqual((await call(history())).events.map(event => event.data),[{commentId:'43',evidence:'sample check'}])
  })
  await open(direct,'once',async call => {
    assert.match((await call(submit(44,'receive'))).message,/ended/)
    assert.deepEqual((await call(answers)).map(a => a.reply),[ok])
    assert.equal((await call(line('@mine:save --text alive'))).kind,'saved')
  })

  // Both original histories shared the same sample evidence. Change the
  // actual mapping without touching any Program or the receiving ledger.
  const remap = mkdtempSync(join(root,'remap-'))
  writeFileSync(path('once'),source.replace('evidence: .evidence','evidence: $comment.revision'))
  await open(remap,'follow',async call => {
    assert.equal((await call(start)).kind,'started')
    assert.deepEqual(await call(submit(65)),ok)
    assert.deepEqual((await call(history())).events.map(e => e.data),[{commentId:'65',evidence:'rev65'}])
    assert.deepEqual(await applied(remap,'instances/ledger','Feedback'),[{commentId:'65',reason:'rev65'}])
  })
  writeFileSync(path('once'),source)

  // No forwarding or parent subscription is required to end the child.
  const grouped = mkdtempSync(join(root,'grouped-'))
  const review = readFileSync(path('review'),'utf8').replaceAll('overnight','once')
  writeFileSync(path('review'),review)
  await open(grouped,'review',async call => {
    assert.equal((await call(line('review as desk'))).kind,'started')
    assert.deepEqual(await call(submit(41)),ok)
    assert.equal((await call(history())).kind,'error')
  })
  await open(grouped,'review',async call => {
    const rejection = await call(submit(42))
    assert.equal(rejection.kind,'error')
    assert.match(rejection.message,/ended/)
    assert.doesNotMatch(rejection.message,/reviewed|night|day/)
    assert.deepEqual((await call(answers)).map(a => a.reply),[ok])
    assert.equal((await applied(grouped,'children/night/instances/pr','Feedback')).length,1)
    assert.equal((await applied(grouped,'children/day/instances/pr','Feedback')).length,0)
  })

  // Give two children the same event name. The second must remain callable
  // from a parent handler after the first ends. Only the second is public.
  const pair = mkdtempSync(join(root,'pair-'))
  const second = 'once --repository ink --intent fix --scope docs as day'
  const relay = 'on @night#reviewed ( -> { id: .commentId, url: .commentId, revision: .commentId, body: .evidence } -> @day:receive )'
  writeFileSync(path('follow'),parent.replace('as night',`as night\n${second}`)
    .replace('events reviewed @night#reviewed','events reviewed @day#reviewed')
    .replace('on @night#reviewed',`${relay}\non @day#reviewed`))
  const result = () => applied(pair,'instances/ledger','Feedback')
  let first
  await open(pair,'follow',async call => {
    assert.equal((await call(start)).kind,'started')
    assert.deepEqual(await call(submit(51)),ok)
    first = await call(history())
    assert.equal(first.events.length,1)
    const emitted = alias => JSON.parse(readFileSync(join(pair,'children',alias,'progress.json'),'utf8'))
      .flatMap(([,state]) => state.emission ? [state.emission.id] : [])
    assert.deepEqual(emitted('day'),[first.events[0].id])
    assert.equal(emitted('night').length,1)
    assert.notDeepEqual(emitted('night'),emitted('day'))
    assert.deepEqual(await result(),[{commentId:'51',reason:'sample check'}])
  })
  await open(pair,'follow',async call => {
    assert.deepEqual(await call(history()),first)
    assert.match((await call(submit(52))).message,/ended/)
    assert.deepEqual(await result(),[{commentId:'51',reason:'sample check'}])
    const checks = await applied(pair,'children/day/instances/verifier','Checks')
    assert.deepEqual(checks.map(p => [p.revision,p.scope,p.problem]),[['51','docs','sample check']])
  })
  console.log('Moved mismatch, direct ending, grouped parent without a listener and two separately ended children checked.')
} finally {
  process.env.FABSH_LAB_ROOT = original
  rmSync(root,{recursive:true,force:true})
}
