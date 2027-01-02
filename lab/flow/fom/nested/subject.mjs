import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { log } from '../composition/programs.mjs'
import { launch, limit } from '../receive/subject.mjs'

async function fixture(root, scopes, target) {
  const path = 'examples/overnight/configured', copy = join(root, path)
  await mkdir(join(copy, 'programs'), {recursive:true})
  for (const file of ['overnight.fab', 'programs/repair.fab']) {
    await copyFile(join(process.env.FABSH_LAB_ROOT, path, file), join(copy, file))
  }
  const script = join(copy, 'review.fab')
  await writeFile(script, `from . use overnight

overnight --repository ink --intent fix --scope ${scopes.night} as night
overnight --repository ink --intent fix --scope ${scopes.day} as day

operations submit --id --url --revision --body (
  -> @${target}:receive
)
`)
  return script
}

// Join each new application to its own journal message. Neither the public
// answer nor a downstream proposal proves that the preceding work committed.
function snapshots(dir, trace) {
  const prior = new Map(), events = [], patches = [], checks = []
  async function applied(path, name, record) {
    const rows = await log(dir, path, {name}), before = prior.get(path) ?? []
    assert.deepEqual(rows.slice(0, before.length), before)
    assert.equal(rows[0]._tag, 'birth')
    const messages = new Map(rows.filter(row => row._tag === 'message').map(row => [row.id, row.msg]))
    for (const row of rows.slice(before.length)) {
      if (row._tag !== 'applied') continue
      const msg = messages.get(row.sourceId)
      if (msg._tag === 'step_ok' || msg._tag === 'step_err') record(msg)
    }
    prior.set(path, rows)
    return rows[0].state.notebook
  }
  return async function snapshot() {
    const children = new Map()
    for (const child of ['night', 'day']) {
      const base = `children/${child}`
      const notebook = await applied(`${base}/instances/pr`, 'Feedback', msg => {
        for (const {name, data} of msg.value.events) {
          assert.equal(name, 'commented')
          const {repository, ...input} = data
          assert.equal(repository, 'ink')
          events.push({child, input})
        }
      })
      children.set(notebook, child)
      await applied(`${base}/children/repair/instances/tool`, 'Patcher', ({cmd}) => {
        assert.equal(cmd.operation, 'propose')
        patches.push({child, input:cmd.input})
      })
      await applied(`${base}/instances/verifier`, 'Checks', ({cmd}) => {
        assert.equal(cmd.operation, 'verify')
        const {patch, ...input} = cmd.input
        checks.push({child, input})
      })
    }
    assert.equal(children.size, 2)
    const attempts = trace.attempts.map(({method, notebook, request, input}) => {
      assert.ok(children.has(notebook))
      return {method, child:children.get(notebook), request, input}
    })
    return structuredClone({attempts, events, patches, checks})
  }
}

export async function run({alias, scopes, target, steps}) {
  assert.ok(['desk','queue'].includes(alias) && ['night','day'].includes(target))
  assert.deepEqual([scopes.night, scopes.day].sort(), ['docs','src'])
  assert.ok(steps.length <= 12)
  const root = await mkdtemp(join(tmpdir(), 'nested-')), dir = join(root, 'room')
  const trace = {attempts:[]}, snapshot = snapshots(dir, trace)
  let server
  try {
    const script = await fixture(root, scopes, target)
    async function open() {
      server = launch(root, dir, script, trace, new URL('./observe.mjs', import.meta.url))
      await limit(server.connect(), 'room startup')
    }
    await open()
    const start = await server.command({op:'line', text:`review as ${alias}`})
    assert.equal(start.reply.kind, 'started', JSON.stringify(start.reply))
    const frames = []
    for (const step of steps) {
      let reply = null
      // command fences after-reply delivery and flushes IPC before we read.
      if (step === 'restart') {
        await server.stop()
        await open()
        await server.command({})
      } else if (step === 'answers') reply = (await server.command({op:'answers', all:true})).reply
      else {
        assert.match(step.call, /^@[^\r\n]+$/)
        reply = (await server.command({op:'line', text:step.call})).reply
      }
      frames.push({reply, ...await limit(snapshot(), 'nested journals')})
    }
    await server.stop()
    server = undefined
    return frames
  } finally {
    try { await server?.stop(true) }
    finally { await rm(root, {recursive:true, force:true}) }
  }
}
