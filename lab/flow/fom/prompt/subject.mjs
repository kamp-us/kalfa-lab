import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { log, Listener } from '../composition/programs.mjs'
import { Brief } from '../composition/plan.mjs'

const source = fileURLToPath(new URL('../remind/remind.fab', import.meta.url))
async function limit(work, label) {
  let timer
  try {
    return await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(`Timeout: ${label}`)), 15000)
    })])
  } finally { clearTimeout(timer) }
}

async function inputs(dir, key, program) {
  const rows = await log(dir, key, program)
  const applied = new Set(rows.filter(row => row._tag === 'applied').map(row => row.sourceId))
  return rows.filter(row => row.msg?._tag === 'step_ok' && applied.has(row.id))
    .map(row => row.msg.cmd.input)
}

export async function withRoom(work, preload) {
  const root = await mkdtemp(join(tmpdir(), 'prompt-'))
  const dir = join(root,'room'), offer = join(root,'remind.fab')
  await copyFile(source,offer)
  const live = new Map()
  function launch(script, ...args) {
    const flags = script === 'serve.mjs' && preload ? ['--import', preload] : []
    const child = spawn(process.execPath, [...flags, script, dir, ...args], {cwd:import.meta.dirname})
    let diagnostics = ''
    const problem = error => { diagnostics += error.message + '\n' }
    child.on('error', problem)
    child.stdin.on('error', problem)
    const closed = new Promise(resolve => child.once('close', (code, signal) => {
      live.delete(child)
      resolve(code ?? signal)
    }))
    live.set(child, closed)
    const out = createInterface({input:child.stdout})[Symbol.asyncIterator]()
    const err = createInterface({input:child.stderr})
    const greeting = new Promise(resolve => {
      err.once('line', resolve)
      err.once('close', () => resolve(undefined))
    })
    err.on('line', line => { diagnostics += line + '\n' })
    async function line() {
      const {done, value} = await limit(out.next(), script + ' stdout')
      if (done) throw Error(`${script} closed stdout: ${diagnostics}`)
      return value
    }
    return {
      line,
      async connect() {
        assert.equal(await limit(greeting, 'client connection'), 'connected', diagnostics)
      },
      async send(text) {
        assert.doesNotMatch(text, /[\r\n]/)
        child.stdin.write(text + '\n')
        return JSON.parse(await line())
      },
      async close() {
        if (script === 'serve.mjs') assert.ok(child.kill('SIGTERM'))
        else child.stdin.end()
        assert.equal(await limit(closed, script + ' exit'), 0, `${script}: ${diagnostics}`)
        assert.ok((await limit(out.next(), script + ' EOF')).done, 'unexpected extra stdout')
      },
    }
  }
  async function start() {
    const server = launch('serve.mjs', offer)
    assert.equal(await server.line(), 'ready')
    return server
  }
  try {
    let server = await start()
    async function restart() {
      await server.close()
      server = await start()
    }
    const result = await work({dir, offer, launch, restart, limit})
    await server.close()
    return result
  } finally {
    for (const child of live.keys()) child.kill('SIGKILL')
    await limit(Promise.all(live.values()), 'cleanup')
    await rm(root, {recursive:true, force:true})
  }
}

export async function run(steps, inspect) {
  return withRoom(async ({dir, offer, launch, restart}) => {
    const clients = new Map(), rows = []
    let started = false
    for (const step of steps) {
      const client = clients.get(step.client)
      let reply = null, scan
      switch (step.op) {
        case 'open': {
          assert.ok(!client)
          const prompt = launch('client.mjs')
          await prompt.connect()
          clients.set(step.client, prompt)
          break
        }
        case 'close':
          await client.close()
          clients.delete(step.client)
          break
        case 'line':
          reply = await client.send(step.text)
          started ||= reply.kind === 'started'
          break
        case 'edit':
          await writeFile(offer,step.source)
          break
        case 'restart':
          assert.equal(clients.size, 0)
          await restart()
          break
        case 'answers': {
          const inspector = launch('client.mjs', '--answers')
          reply = JSON.parse(await inspector.line())
          await inspector.close()
          break
        }
        case 'scan': {
          assert.ok(started)
          const scanner = launch('client.mjs', '--scan', step.path)
          scan = JSON.parse(await scanner.line())
          await scanner.close()
          break
        }
        default: throw Error(`Unknown step ${step.op}`)
      }
      // Opening a journal can create files. Do not probe a not-yet-started job.
      const reviews = started ? await limit(inputs(dir, 'instances/report', Brief), 'Brief') : []
      const reports = started ? await limit(inputs(dir, 'listener', Listener), 'Listener') : []
      if (step.op === 'scan') {
        const prior = rows.at(-1).reports
        assert.deepEqual(reports.slice(0, prior.length), prior)
        assert.deepEqual(scan, {kind:'scan', reports:reports.slice(prior.length)})
      }
      const row = {reply, reviews, reports}
      if (started && inspect) await limit(inspect(dir, step, row), 'inspect')
      rows.push(row)
    }
    for (const client of clients.values()) await client.close()
    return rows
  })
}
