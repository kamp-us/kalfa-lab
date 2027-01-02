// Run in the packed consumer with FABSH_LAB_ROOT pointing at the Lab checkout.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'

const args = {repository:'team/fern', intent:'fix retry logic', scope:'lib/net'}
const first = {id:'41', url:'local/41', revision:'rev-41', body:'Timeout is too short.'}
const second = {id:'42', url:'local/42', revision:'rev-42', body:'Retry count is missing.'}
const review = ({revision,body}) => ({revision, problem:body, intent:args.intent, scope:args.scope})
const proposal = comment => ({repository:args.repository, ...review(comment),
  patch:`Sample edit for ${args.repository}@${comment.revision}: ${comment.body}`})
const finding = comment => ({proposal:proposal(comment), verdict:'verified', evidence:'sample check'})

// Like repair/observe.mjs, intercept the adapter only in the worker. Observe
// opens *before* they can fail and client attempts even on a cached answer.
function observe() {
  const adapter = new URL('../../host.ts', import.meta.url).href
  globalThis.traceStartup = event => writeSync(3, JSON.stringify(event) + '\n')
  registerHooks({load(url, context, next) {
    const result = next(url, context)
    if (url !== adapter) return result
    let source = String(result.source)
    for (const [target, event] of [
      ['const host = yield* open(program, setup, journal, ...start)', '{open:program.name, alias}'],
      ['return client.operations[name]!(input)', '{program:program.name, kind, name, input}'],
    ]) {
      assert.equal(source.split(target).length, 2, target)
      source = source.replace(target, `globalThis.traceStartup(${event}); ${target}`)
    }
    return {...result, source}
  }})
}

async function worker(dir, phase) {
  observe()
  const {checkpoints} = await import('../../host.ts')
  const {openFile} = await import('../demo/main.mjs')
  const {dispatcher} = await import('../demo/session.mjs')
  const path = join(process.env.FABSH_LAB_ROOT, 'examples/overnight/configured/overnight.fab')
  const scope = phase === 'refuse' ? 'docs/v2' : args.scope
  const caller = `overnight --repository "${args.repository}" --intent "${args.intent}" --scope "${scope}" as night`
  const run = Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const {plan, job, client} = yield* openFile(dir, path, caller)
    assert.notEqual(phase, 'refuse', 'changed scope accepted')
    const progress = join(dir, 'progress')
    mkdirSync(progress, {recursive:true})
    const dispatch = dispatcher(plan, job, client, {progress:checkpoints(progress), publish() {}})
    const comments = phase === 'cut' ? [first] : phase === 'resume' ? [second] : [first, second, first]
    for (const [index, comment] of comments.entries()) {
      const received = yield* job.hosts.get('pr').call('send', `${phase}-${index}`, 'receive', comment)
      assert.equal(received, true)
      yield* Effect.promise(() => dispatch())
      assert.deepEqual(yield* job.hosts.get('verifier').outputs.findings,
        (phase === 'resume' ? [first, second] : comments.slice(0,index+1)).map(finding))
      globalThis.traceStartup({done:comment.id})
      // Still inside Effect.scoped: no graceful release of the notebooks.
      if (phase === 'cut') process.kill(process.pid, 'SIGKILL')
    }
    yield* Effect.promise(() => dispatch()) // re-read the same events, not new receives
  })))
  if (phase === 'refuse') await assert.rejects(run, /Startup arguments changed for this script/)
  else await run
}

function step(dir, phase, comments) {
  const child = spawnSync(process.execPath, [import.meta.filename, dir, phase], {
    stdio:['ignore','inherit','inherit','pipe'], encoding:'utf8', timeout:30000,
  })
  if (child.error) throw child.error
  assert.deepEqual([child.status, child.signal], phase === 'cut' ? [null,'SIGKILL'] : [0,null])
  const trace = child.output[3].trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  if (phase === 'refuse') return assert.deepEqual(trace, [], 'native work before refusal')
  assert.deepEqual(trace.filter(e => e.open).sort((a,b) => a.alias.localeCompare(b.alias)), [
    {open:'Feedback', alias:'pr'}, {open:'Patcher', alias:'tool'}, {open:'Checks', alias:'verifier'},
  ])
  assert.deepEqual(trace.filter(e => !e.open), comments.flatMap(comment => [
    {program:'Feedback', kind:'send', name:'receive', input:comment},
    {program:'Patcher', kind:'send', name:'propose', input:review(comment)},
    {program:'Checks', kind:'send', name:'verify', input:proposal(comment)},
    {done:comment.id},
  ]))
}

function snapshot(dir) {
  return readdirSync(dir, {recursive:true, withFileTypes:true}).filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name)).sort().map(path => [path, readFileSync(path)])
}

async function journals(dir, comments) {
  const {log} = await import('../composition/programs.mjs')
  const notebooks = []
  for (const [path, name, operation, input, reply] of [
    ['instances/pr', 'Feedback', 'receive', c => c, () => true],
    ['children/repair/instances/tool', 'Patcher', 'propose', review, proposal],
    ['instances/verifier', 'Checks', 'verify', proposal, finding],
  ]) {
    const rows = await log(dir, path, {name})
    assert.deepEqual(rows[0].state.args, {repository:args.repository})
    notebooks.push(rows[0].state.notebook)
    const applied = new Set(rows.filter(r => r._tag === 'applied').map(r => r.sourceId))
    const answers = rows.filter(r => r._tag === 'message' && r.msg._tag === 'step_ok' && applied.has(r.id))
    assert.deepEqual(answers.map(({msg:{cmd,value}}) => ({operation:cmd.operation, input:cmd.input,
      reply:value.reply, events:value.events})), comments.map(c => ({operation, input:input(c), reply:reply(c),
      events:name === 'Feedback' ? [{_tag:'event', name:'commented', data:{repository:args.repository,...c}}] : [],
    })), name)
  }
  assert.equal(new Set(notebooks).size, 3)
  return notebooks
}

if (process.argv[3]) await worker(process.argv[2], process.argv[3])
else {
  const root = mkdtempSync(join(tmpdir(), 'startup-cut-'))
  try {
    const dir = join(root, 'restart')
    step(dir, 'cut', [first])
    const notebooks = await journals(dir, [first])
    const before = snapshot(dir)
    step(dir, 'refuse', [])
    assert.deepEqual(snapshot(dir), before, 'refusal changed saved job')
    step(dir, 'resume', [second])
    assert.deepEqual(await journals(dir, [first, second]), notebooks)

    const live = join(root, 'live')
    const repeated = [first, second, first]
    step(live, 'live', repeated)
    await journals(live, repeated)
    console.log('SIGKILL after 41; changed scope: no opens or journal changes; resumed 42; live job: 41,42,41')
  } finally { rmSync(root, {recursive:true, force:true}) }
}
