// Like receive/crash, cut after the native commit but before the caller hears it.
// Both siblings accept answer and both scans name the same file. Check which
// notebook changed and which question survived, not just the reply count.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { trace } from './trace.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

function observe(dir, cut) {
  const record = row => appendFileSync(join(dir, 'attempts'), JSON.stringify(row) + '\n')
  trace(record, (request,reply) => {
    if (!cut) return
    record({committed:request, reply})
    process.kill(process.pid, 'SIGKILL')
  })
}

function identity(value) { assert.ok(typeof value === 'string' && value.length) }
const prompt = join(import.meta.dirname, '../prompt')
const path = './exports/a.wav'
const route = {actor:'desk', operation:'resolve'}

async function trial(dir) {
  const {log, read} = await import('../composition/programs.mjs')
  const script = join(process.env.FABSH_LAB_ROOT, 'examples/questions/decision.fab')
  const prior = new Map(), expected = [], questions = []
  let input, args, history, send
  function client(status, ...flags) {
    const result = spawnSync(process.execPath, [join(prompt, 'client.mjs'), dir, ...flags], {
      input:flags.length ? '' : 'decision as desk\n', encoding:'utf8', timeout:15000,
    })
    if (result.error) throw result.error
    assert.equal(result.status, status === 'lost' ? 1 : status, result.stderr)
    if (status !== 'lost') return JSON.parse(result.stdout)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /Lost the room before receiving an answer/)
  }
  function traffic(...batch) {
    expected.push(...batch)
    const lines = readFileSync(join(dir, 'attempts'), 'utf8').trim().split('\n')
    assert.deepEqual(lines.map(line => JSON.parse(line)), expected)
  }
  async function journal(child, name) {
    const rows = await log(dir, `instances/${child}`, {name}), before = prior.get(child) ?? []
    assert.deepEqual(rows.slice(0, before.length), before)
    prior.set(child, rows)
    assert.equal(rows[0]._tag, 'birth')
    const {notebook} = rows[0].state
    identity(notebook)
    const results = []
    for (const row of rows) {
      if (row._tag !== 'message') continue
      assert.notEqual(row.msg._tag, 'step_err')
      if (row.msg._tag !== 'step_ok') continue
      assert.equal(rows.filter(r => r._tag === 'applied' && r.sourceId === row.id).length, 1)
      results.push(row.msg)
    }
    return {notebook, results}
  }
  async function snapshot(answered) {
    const files = await journal('files', 'Watch')
    const left = await journal('left', 'Reviewer'), right = await journal('right', 'Reviewer')
    assert.notEqual(left.notebook, right.notebook)
    assert.deepEqual(left.results, [])
    assert.equal(files.results.length, 2)
    assert.equal(right.results.length, answered ? 3 : 2)
    for (const [i, {data}] of questions.entries()) {
      for (const [result, operation, name] of [[files.results[i], 'scan', 'scanned'], [right.results[i], 'review', 'asks']]) {
        const {cmd, value} = result
        assert.deepEqual([cmd.operation, cmd.input, value.reply, value.events],
          [operation, data, true, [{_tag:'event', name, data}]])
      }
    }
    if (!answered) return
    const {cmd, value} = right.results[2]
    identity(cmd.id)
    assert.deepEqual([cmd.operation, cmd.input, value.reply, value.events], ['answer', input, input, []])
    assert.deepEqual(value.writes['["outstanding"]'], [questions[0].data])
    assert.deepEqual(value.writes['["decisions"]'], [input])
    return {method:'send', notebook:right.notebook, request:cmd.id, input}
  }

  for (const phase of ['cut', 'recover', 'reopen']) {
    const child = spawn(process.execPath, ['--import', import.meta.url + '?' + phase, join(prompt, 'serve.mjs'), dir, script],
      {stdio:['ignore','pipe','inherit'], timeout:30000, killSignal:'SIGKILL'})
    const closed = once(child, 'close')
    try {
      const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]()
      assert.equal((await lines.next()).value, 'ready')
      if (phase === 'cut') {
        assert.deepEqual(client(0), {kind:'started', alias:'desk'})
        for (let i = 0; i < 2; i++) {
          assert.equal(client(0, '--scan', path).kind, 'scan')
          const open = client(0, '--questions')
          const {id, data:{change}} = open[i]
          identity(id)
          identity(change)
          questions.push({id, ...route, data:{path, change}})
          assert.deepEqual(open, questions)
        }
        const [first, second] = questions
        assert.notEqual(first.id, second.id)
        assert.notEqual(first.data.change, second.data.change)
        await snapshot(false)
        input = {change:second.data.change, decision:'redo'}
        args = ['--reply', second.id, `@desk:resolve --change ${input.change} --decision redo`]
        client('lost', ...args)
        assert.deepEqual(await closed, [null, 'SIGKILL'])
        send = await snapshot(true)
        traffic(send, {committed:send.request, reply:input})
        // Pin the public receipt before recovery; the native ID may differ.
        const calls = read(dir, 'calls.json')
        assert.equal(calls.length, 1)
        const [{request, question}] = calls
        identity(request)
        assert.equal(question, second.id)
        history = [{...route, request, input, reply:{kind:'success', value:input}}]
        continue
      }
      traffic()
      await snapshot(true)
      assert.deepEqual(client(0, '--questions'), [questions[0]])
      traffic()
      const stale = client(1, ...args)
      assert.equal(stale.kind, 'error')
      identity(stale.message)
      assert.deepEqual(client(0, '--questions'), [questions[0]])
      traffic()
      assert.deepEqual(client(0, '--answers', '--all'), history)
      traffic({...send, method:'lookup'})
      assert.deepEqual(client(0, '--questions'), [questions[0]])
      child.kill('SIGTERM')
      assert.deepEqual(await closed, [0, null])
      traffic()
      await snapshot(true)
    } finally { if (child.kill('SIGKILL')) await closed }
  }
}

const mode = new URL(import.meta.url).search
if (mode) observe(process.argv[2], mode === '?cut')
else {
  const dir = mkdtempSync(join(tmpdir(), 'questions-cut-'))
  try { await trial(dir) } finally { rmSync(dir, {recursive:true, force:true}) }
  console.log('SIGKILL after second answer commit, no reply; two reopens, one decision, original receipt, stale refused, first still open')
}
