import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { log } from '../composition/programs.mjs'
import { launch, limit } from '../receive/subject.mjs'

const children = ['left', 'right']
async function fixture(root, target) {
  const path = 'examples/questions/decision.fab'
  const source = await readFile(join(process.env.FABSH_LAB_ROOT, path), 'utf8')
  await mkdir(join(root, 'examples/questions'), {recursive:true})
  const script = join(root, path)
  // Keep both starts in the same order. Only change references to the worker.
  await writeFile(script, source.replaceAll('right:', `${target}:`).replaceAll('right#', `${target}#`))
  return script
}

function snapshots(dir, target, trace) {
  const prior = new Map()
  async function journal(child, name) {
    const rows = await log(dir, `instances/${child}`, {name}), before = prior.get(child) ?? []
    assert.deepEqual(rows.slice(0, before.length), before)
    prior.set(child, rows)
    assert.equal(rows[0]._tag, 'birth')
    const messages = new Map(rows.filter(row => row._tag === 'message').map(row => [row.id, row.msg]))
    const results = []
    for (const row of rows) {
      if (row._tag !== 'applied') continue
      const msg = messages.get(row.sourceId)
      assert.notEqual(msg._tag, 'step_err')
      if (msg._tag === 'step_ok') results.push(msg)
    }
    return {notebook:rows[0].state.notebook, results}
  }

  function emitted({cmd, value}, operation, event) {
    assert.equal(cmd.operation, operation)
    assert.equal(value.reply, true)
    assert.equal(value.events.length, 1)
    const [{name, data}] = value.events
    assert.equal(name, event)
    assert.deepEqual(data, cmd.input)
    return data
  }

  return async function snapshot(paths, open) {
    const watch = await journal('files', 'Watch')
    const scans = watch.results.map(result => emitted(result, 'scan', 'scanned'))
    assert.deepEqual(scans.map(scan => scan.path), paths)
    assert.equal(new Set(scans.map(scan => scan.change)).size, scans.length)
    const notebooks = new Map(), answers = []
    for (const child of children) {
      const {notebook, results} = await journal(child, 'Reviewer')
      notebooks.set(notebook, child)
      const asks = []
      for (const result of results) {
        const {cmd, value} = result
        if (cmd.operation === 'review') asks.push(emitted(result, 'review', 'asks'))
        else {
          assert.equal(cmd.operation, 'answer')
          assert.deepEqual(value.reply, cmd.input)
          answers.push({child, request:cmd.id, input:cmd.input})
        }
      }
      assert.deepEqual(asks, child === target ? scans : [])
    }
    assert.equal(notebooks.size, 2)
    const resolved = new Set(answers.map(answer => answer.input.change))
    assert.deepEqual(open.map(question => question.data), scans.filter(scan => !resolved.has(scan.change)))
    // Resolve the actual client from birth records, never from the job target.
    const attempts = trace.attempts.map(({method, notebook, request, input}) => {
      assert.ok(notebooks.has(notebook))
      return {method, child:notebooks.get(notebook), request, input}
    })
    const sends = attempts.filter(row => row.method === 'send')
      .map(({child, request, input}) => ({child, request, input}))
    assert.deepEqual(answers, sends)
    const applied = answers.map(({child, input}) => ({child, input}))
    return structuredClone({open, attempts, applied})
  }
}

function response({alias, target}, {answer, decision, wrong}, originals) {
  const original = originals[answer]
  const operation = wrong === 'private' ? `@${target}:answer` : `@${alias}:resolve`
  const change = wrong === 'change'
    ? originals.find(other => other !== original)?.change ?? randomUUID() : original.change
  const text = `${operation} --change ${change} --decision ${decision}`
  if (wrong === 'direct') return {op:'line', text}
  return {op:'reply', id:wrong === 'id' ? randomUUID() : original.id, text}
}

export async function run(job) {
  const {alias, target, steps} = job
  assert.ok(['desk','queue'].includes(alias) && children.includes(target))
  assert.ok(steps.length <= 14)
  const root = await mkdtemp(join(tmpdir(), 'questions-')), dir = join(root, 'room')
  const trace = {attempts:[]}, snapshot = snapshots(dir, target, trace)
  let server
  try {
    const script = await fixture(root, target)
    async function start() {
      server = launch(root, dir, script, trace, new URL('./observe.mjs', import.meta.url))
      await limit(server.connect(), 'room startup')
    }
    await start()
    const started = await server.command({op:'line', text:`decision as ${alias}`})
    assert.equal(started.reply.kind, 'started', JSON.stringify(started.reply))
    const frames = [], paths = [], originals = []
    for (const step of steps) {
      let reply = null
      if (step === 'restart') {
        await server.stop()
        await start()
      } else if (step === 'answers') reply = (await server.command({op:'answers', all:true})).reply
      else if (step.scan) {
        const path = `./exports/${step.scan}.wav`
        const scan = await server.command({op:'scan', path})
        assert.equal(scan.reply.kind, 'scan', JSON.stringify(scan.reply))
        paths.push(path)
      } else reply = (await server.command(response(job, step, originals))).reply

      // The socket barrier also drains startup attempts after each restart.
      const {reply:open} = await server.command({op:'questions'})
      assert.ok(Array.isArray(open), JSON.stringify(open))
      // Check both actual notebooks first. A call sent to the sibling can
      // leave no question to read, even though the scan itself succeeded.
      const observed = await limit(snapshot(paths, open), 'question journals')
      if (step.scan) {
        const question = open.at(-1)
        assert.ok(question, 'Every fresh scan must leave an open question')
        originals.push({id:question.id, change:question.data.change})
      }
      frames.push({reply, ...observed})
    }
    await server.stop()
    server = undefined
    return frames
  } finally {
    try { await server?.stop(true) }
    finally { await rm(root, {recursive:true, force:true}) }
  }
}
