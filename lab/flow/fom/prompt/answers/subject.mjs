import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Notes } from '../../../../../examples/notes/whole/Notes.ts'
import { bookNames, emissions, externalEdit, log } from '../../composition/programs.mjs'

const here = path => resolve(import.meta.dirname, path)
async function limit(work, label) {
  let timer
  try {
    return await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(`Timeout: ${label}`)), 15000)
    })])
  } finally { clearTimeout(timer) }
}

async function until(check, label) {
  const deadline = Date.now() + 15000
  while (!await check()) {
    if (Date.now() >= deadline) throw Error(`Timeout: ${label}`)
    await delay(10)
  }
}

export async function run(steps) {
  const dir = await mkdtemp(join(tmpdir(), 'answers-'))
  const hold = join(dir, 'hold'), committed = join(dir, 'committed'), api = join(dir, 'api.log')
  const live = new Map(), rows = [], saved = [], prior = new Map()
  const names = new Map()
  let server, away

  function launch(...args) {
    const child = spawn(process.execPath, args, {cwd:import.meta.dirname})
    let stdout = '', stderr = ''
    const problem = error => { stderr += error.message + '\n' }
    child.on('error', problem)
    child.stdin.on('error', problem)
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    const closed = new Promise(resolve => child.once('close', (code, signal) => {
      live.delete(child)
      resolve(code ?? signal)
    }))
    live.set(child, closed)
    return {
      child,
      running() { assert.ok(live.has(child), `Unexpected exit: ${stderr} ${stdout}`) },
      output() { return stdout },
      async finish(expected = 0) {
        const result = await limit(closed, `${args[0]} exit`)
        assert.equal(result, expected, `${args[0]}: ${stderr}`)
        return stdout
      },
    }
  }

  async function start() {
    server = launch('--import', here('observe.mjs'), here('../serve.mjs'), dir, here('../../remind/remind.fab'))
    await until(() => {
      server.running()
      return server.output().includes('\n')
    }, 'room ready')
    assert.equal(server.output(), 'ready\n')
  }
  async function stop() {
    assert.ok(server.child.kill('SIGTERM'))
    assert.equal(await server.finish(), 'ready\n')
  }

  const journal = book => limit(log(dir, book, Notes), `Notes @${book}`)
  async function snapshot(op) {
    server.running()
    for (const book of bookNames) {
      const records = await journal(book)
      const notebook = records[0].state.notebook
      assert.ok(typeof notebook === 'string' && notebook.length)
      if (op === 'initial') {
        assert.ok(!prior.has(notebook), 'distinct notebooks')
        names.set(book, notebook)
      }
      assert.equal(notebook, names.get(book))
      const before = prior.get(notebook) ?? []
      assert.deepEqual(records.slice(0, before.length), before)
      if (op === 'answers' || op === 'reject') assert.equal(records.length, before.length, `Notes changed on ${op}`)
      const events = emissions(records), previous = emissions(before)
      assert.deepEqual(events.slice(0, previous.length), previous)
      for (const {name, data} of events.slice(previous.length)) {
        if (name !== 'saved') continue
        assert.equal(op, 'save', `unexpected Save on ${op}`)
        saved.push({notebook, id:data.id, text:data.text})
      }
      prior.set(notebook, records)
    }
  }

  async function client(step) {
    if (step.lose) {
      assert.equal(step.op, 'save')
      await rm(committed, {force:true})
      await writeFile(hold, '', {flag:'wx'})
    }
    const answers = step.op === 'answers'
    const prompt = launch(here('../client.mjs'), dir, ...(answers ? ['--answers'] : []))
    if (answers) prompt.child.stdin.end()
    else {
      assert.ok(bookNames.includes(step.book))
      assert.doesNotMatch(step.text, /["\\\r\n]/)
      prompt.child.stdin.end(`@${step.book}:${step.op} --text "${step.text}"\n`)
    }
    if (!step.lose) return JSON.parse(await prompt.finish())

    await until(() => {
      server.running()
      prompt.running()
      return existsSync(committed)
    }, 'Save commit before delivery')
    // Check the receiver's journal, not just the signal from the preload.
    // Even a refused Save must have its own answer before the client dies.
    const id = await readFile(committed,'utf8')
    const before = prior.get(names.get(step.book))
    const added = (await journal(step.book)).slice(before.length)
    const applied = new Set(added.filter(row => row._tag === 'applied').map(row => row.sourceId))
    assert.ok(added.some(row => row.msg?._tag === (step.text.trim() ? 'step_ok' : 'step_err') &&
      row.msg.cmd.operation === 'save' && row.msg.cmd.id === id && row.msg.cmd.input.text === step.text && applied.has(row.id)))
    assert.ok(prompt.child.kill('SIGKILL'))
    assert.equal(await prompt.finish('SIGKILL'), '', 'lost prompt received output')
    await unlink(hold)
    // Cross the room's serial queue before another lost Save can recreate hold.
    // Reject at the prompt, without dispatching a notebook operation.
    const probe = launch(here('../client.mjs'), dir)
    probe.child.stdin.end('@missing:search --text "probe"\n')
    assert.equal(JSON.parse(await probe.finish()).kind, 'error')
    return null
  }

  try {
    await start()
    await snapshot('initial')
    for (const step of steps) {
      let reply = null
      switch (step.op) {
        case 'save': case 'search': case 'answers':
          reply = await client(step)
          break
        case 'reject':
          await writeFile(join(dir,'reject-input'), '', {flag:'wx'})
          reply = await client({...step,op:'save'})
          break
        case 'replace': case 'restore': {
          await stop()
          const mine = join(dir,'mine'), original = join(dir,'original')
          if (step.op === 'replace') {
            away = names.get('mine')
            await rename(mine,original)
            await start()
            const next = (await journal('mine'))[0].state.notebook
            assert.ok(next && !prior.has(next))
            names.set('mine',next)
          } else {
            await rename(mine,join(dir,'replacement'))
            await rename(original,mine)
            names.set('mine',away)
            await start()
          }
          break
        }
        case 'restart': case 'archive': case 'swap': {
          await stop()
          if (step.op === 'archive') await limit(externalEdit(dir, step), 'archive')
          if (step.op === 'swap') {
            const mine = join(dir,'mine'), can = join(dir,'can'), tmp = join(dir,'swapping')
            await rename(mine, tmp)
            await rename(can, mine)
            await rename(tmp, can)
            const original = names.get('mine')
            names.set('mine', names.get('can'))
            names.set('can', original)
          }
          await start()
          break
        }
        default: throw Error(`Unknown step ${step.op}`)
      }
      await snapshot(step.op)
      const lines = existsSync(api) ? await readFile(api, 'utf8') : ''
      const calls = lines.split('\n').filter(Boolean).map(line => JSON.parse(line))
      const previous = rows.at(-1)?.calls ?? []
      assert.deepEqual(calls.slice(0, previous.length), previous)
      const sends = calls.slice(previous.length).filter(call => call.method === 'send')
      assert.equal(sends.length, Number(step.op === 'save' || step.op === 'reject'), `sends on ${step.op}`)
      if (step.op === 'reject') assert.equal(await readFile(join(dir,'rejected'),'utf8'), sends[0].request)
      rows.push({reply, calls, saved:saved.slice()})
    }
    await stop()
    return rows
  } finally {
    for (const child of live.keys()) child.kill('SIGKILL')
    await limit(Promise.all(live.values()), 'cleanup')
    await rm(dir, {recursive:true, force:true})
  }
}
