import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { log } from '../composition/programs.mjs'
import { launch, limit } from '../receive/subject.mjs'

async function fixture(root, {child, event, final}) {
  const path = 'examples/overnight/configured'
  const source = join(process.env.FABSH_LAB_ROOT, path), copy = join(root, path)
  await mkdir(join(copy, 'programs'), {recursive:true})
  const repair = 'programs/repair.fab'
  await copyFile(join(source, repair), join(copy, repair))
  const once = await readFile(join(source, 'once.fab'), 'utf8')
  const follow = await readFile(join(source, 'follow.fab'), 'utf8')
  assert.equal(once.split('reviewed!').length, 3)
  await writeFile(join(copy, 'once.fab'), once.replaceAll('reviewed!', final ? `${event}!` : event))
  const script = join(copy, 'follow.fab')
  await writeFile(script, follow.replaceAll('night', child).replaceAll('reviewed', event))
  return script
}

// A send alone does not prove an application. Join each applied row to its
// result message, preserving application order and checking journal prefixes.
function snapshots(dir, child, trace) {
  const prior = new Map(), base = `children/${child}`
  async function applied(path, name, operation) {
    const rows = await log(dir, path, {name}), before = prior.get(path) ?? []
    assert.deepEqual(rows.slice(0, before.length), before)
    prior.set(path, rows)
    assert.equal(rows[0]._tag, 'birth')
    const messages = new Map(rows.filter(row => row._tag === 'message').map(row => [row.id, row.msg]))
    const results = []
    for (const row of rows) {
      if (row._tag !== 'applied') continue
      const msg = messages.get(row.sourceId)
      if (msg._tag !== 'step_ok' && msg._tag !== 'step_err') continue
      assert.equal(msg.cmd.operation, operation)
      assert.equal(msg._tag, 'step_ok')
      results.push(msg)
    }
    return {notebook:rows[0].state.notebook, results}
  }
  return async function snapshot(events) {
    const feedback = await applied(`${base}/instances/pr`, 'Feedback', 'receive')
    const patches = await applied(`${base}/children/repair/instances/tool`, 'Patcher', 'propose')
    const checks = await applied(`${base}/instances/verifier`, 'Checks', 'verify')
    const ledger = await applied('instances/ledger', 'Feedback', 'flag')
    assert.notEqual(ledger.notebook, feedback.notebook)
    const attempts = trace.attempts.map(({method, notebook, request, input}) => {
      assert.equal(notebook, feedback.notebook)
      return {method, request, input}
    })
    const sends = attempts.filter(attempt => attempt.method === 'send')
    assert.equal(feedback.results.length, sends.length)
    assert.equal(patches.results.length, sends.length)
    assert.equal(checks.results.length, sends.length)
    assert.equal(events.length, sends.length)
    for (const [i, {cmd, value}] of feedback.results.entries()) {
      assert.deepEqual(cmd.input, sends[i].input)
      assert.equal(value.events.length, 1)
      const [{name, data}] = value.events
      assert.equal(name, 'commented')
      assert.deepEqual(data, {repository:'ink', ...cmd.input})
      assert.equal(events[i].data.commentId, data.id)
    }
    const records = ledger.results.map(({cmd}) => cmd.input)
    return structuredClone({attempts, events, records})
  }
}

export async function run(job) {
  const {alias, child, event, final, steps} = job
  assert.ok(['desk','queue'].includes(alias) && ['night','day'].includes(child))
  assert.ok(['reviewed','finished'].includes(event) && typeof final === 'boolean')
  assert.ok(steps.length <= 10)
  const root = await mkdtemp(join(tmpdir(), 'finality-')), dir = join(root, 'room')
  const trace = {attempts:[]}, snapshot = snapshots(dir, child, trace)
  let server
  try {
    const script = await fixture(root, job)
    async function open() {
      server = launch(root, dir, script, trace, new URL('../nested/observe.mjs', import.meta.url))
      await limit(server.connect(), 'room startup')
    }
    await open()
    const start = await server.command({op:'line', text:`follow as ${alias}`})
    assert.equal(start.reply.kind, 'started', JSON.stringify(start.reply))
    const frames = []
    for (const step of steps) {
      let reply = null
      if (step === 'restart') {
        await server.stop()
        await open()
      } else if (step === 'answers') reply = (await server.command({op:'answers', all:true})).reply
      else {
        const {id, revision} = step
        assert.match(id, /^[a-zA-Z0-9]+$/)
        assert.match(revision, /^[a-zA-Z0-9]+$/)
        const text = `@${alias}:submit --id ${id} --url local/${id} --revision ${revision} --body "Fix ${id}"`
        reply = (await server.command({op:'line', text})).reply
      }
      // The history command also flushes startup attempts after a restart.
      const {reply:history} = await server.command({op:'history', text:`@${alias}#${event}`})
      assert.equal(history.kind, 'history', JSON.stringify(history))
      assert.equal(history.actor, alias)
      assert.equal(history.name, event)
      frames.push({reply, ...await limit(snapshot(history.events), 'finality journals')})
    }
    await server.stop()
    server = undefined
    return frames
  } finally {
    try { await server?.stop(true) }
    finally { await rm(root, {recursive:true, force:true}) }
  }
}
