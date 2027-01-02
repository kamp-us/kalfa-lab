import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { emissions, log } from '../composition/programs.mjs'

async function fixture(root, target) {
  const path = 'examples/overnight/configured'
  const source = join(process.env.FABSH_LAB_ROOT, path), copy = join(root, path)
  await mkdir(join(copy, 'programs'), {recursive:true})
  const repair = 'programs/repair.fab'
  await copyFile(join(source, repair), join(copy, repair))
  const text = await readFile(join(source, 'overnight.fab'), 'utf8')
  const start = 'feedback --repository $repository as pr'
  assert.ok(text.includes(start) && text.includes('operations receive @pr:receive'))
  const script = join(copy, 'overnight.fab')
  await writeFile(script, text.replace(start, `${start}\nfeedback --repository $repository as desk`)
    .replaceAll('@pr', `@${target}`))
  return script
}

export async function limit(work, label, ms = 15000) {
  let timer
  try {
    return await Promise.race([work, new Promise((resolve, reject) => {
      timer = setTimeout(() => label ? reject(Error(`Timeout: ${label}`)) : resolve(null), ms)
    })])
  } finally { clearTimeout(timer) }
}

export function launch(root, dir, script, trace, observer = new URL('./observe.mjs', import.meta.url)) {
  const child = spawn(process.execPath, ['--import', observer.href,
    '../prompt/serve.mjs', dir, script], {cwd:import.meta.dirname,
    env:{...process.env, FABSH_LAB_ROOT:root}, stdio:['ignore','pipe','pipe','ipc']})
  const closed = once(child, 'close')
  let diagnostics = '', socket, lines, entered, flushed
  child.stderr.on('data', data => { diagnostics += data })
  child.on('message', message => {
    switch (message.type) {
      case 'attempt': trace.attempts.push(message); break
      case 'entered':
        trace.proposals.push(message.proposal)
        // A replay during startup must remain observable, not deadlock
        // before the socket opens. No caller can be waiting for it.
        if (entered) entered.resolve('entered')
        else child.send('release')
        break
      case 'completed': trace.completed++; break
      case 'flushed': flushed.resolve(); break
    }
  })
  async function read() {
    const {done, value} = await lines.next()
    if (done) throw Error(`Room disconnected: ${diagnostics}`)
    return JSON.parse(value)
  }
  async function command(request) {
    // Pipeline a non-command on the same connection. Its response fences
    // downstream work without performing another send or receipt lookup.
    entered = Promise.withResolvers()
    socket.write(JSON.stringify(request) + '\n{}\n')
    const reply = read(), barrier = reply.then(read)
    let atGate
    while (await Promise.race([entered.promise, barrier]) === 'entered') {
      // Only an actual socket reply counts. On timeout retain null, release
      // the verifier, and collect the eventual response separately.
      atGate ??= {reply:await limit(reply, null, 2000), completed:trace.completed}
      entered = Promise.withResolvers()
      child.send('release')
    }
    assert.equal((await barrier).kind, 'error')
    // Socket and IPC are independent streams. Drain the latter before taking
    // a snapshot, even when the command didn't run a verifier.
    flushed = Promise.withResolvers()
    child.send('flush')
    await flushed.promise
    entered = undefined
    return {reply:await reply, ...(atGate && {atGate})}
  }
  return {
    async connect() {
      const out = createInterface({input:child.stdout})[Symbol.asyncIterator]()
      assert.equal((await out.next()).value, 'ready', diagnostics)
      // Unix sockets have a short path limit. Use the same relative address
      // as the CLI client, even in a deeply nested packed consumer.
      const cwd = process.cwd()
      process.chdir(dir)
      try {
        socket = createConnection('./room.sock')
        await once(socket, 'connect')
      } finally { process.chdir(cwd) }
      lines = createInterface({input:socket})[Symbol.asyncIterator]()
    },
    command:request => limit(command(request), JSON.stringify(request)),
    async stop(force = false) {
      socket?.destroy()
      if (child.exitCode === null) child.kill(force ? 'SIGKILL' : 'SIGTERM')
      const [code] = await limit(closed, 'room exit')
      if (!force) assert.equal(code, 0, diagnostics)
    },
  }
}

// Resolve notebook identities from independent journals, not the public
// alias, the declared target or the answer record. Preserve step order.
function snapshots(dir, trace) {
  const aliases = new Map(), events = [], prior = new Map()
  return async function snapshot() {
    for (const alias of ['pr', 'desk']) {
      const rows = await log(dir, `instances/${alias}`, {name:'Feedback'})
      const before = prior.get(alias) ?? []
      assert.deepEqual(rows.slice(0, before.length), before)
      aliases.set(rows[0].state.notebook, alias)
      for (const {name, data} of emissions(rows).slice(emissions(before).length)) {
        assert.equal(name, 'commented')
        const {repository, ...input} = data
        assert.equal(repository, 'lab')
        events.push({alias, input})
      }
      prior.set(alias, rows)
    }
    assert.equal(aliases.size, 2)
    const attempts = trace.attempts.map(({method, notebook, request, input}) => {
      assert.ok(aliases.has(notebook))
      return {method, alias:aliases.get(notebook), request, input}
    })
    assert.equal(trace.completed, trace.proposals.length, 'unfinished verification')
    const verifications = trace.proposals.map(({revision, problem, intent, scope, repository}) =>
      ({revision, problem, intent, scope, repository}))
    return structuredClone({attempts, events, verifications})
  }
}

export async function run({alias, target, steps}) {
  assert.ok(['night','day'].includes(alias) && ['pr','desk'].includes(target))
  assert.ok(steps.length <= 12)
  const root = await mkdtemp(join(tmpdir(), 'recv-')), dir = join(root, 'room')
  const trace = {attempts:[], proposals:[], completed:0}, snapshot = snapshots(dir, trace)
  let server
  try {
    const script = await fixture(root, target)
    async function open() {
      server = launch(root, dir, script, trace)
      await limit(server.connect(), 'room startup')
    }
    await open()
    const text = `overnight --repository lab --intent fix --scope src as ${alias}`
    const {reply} = await server.command({op:'line', text})
    assert.equal(reply.kind, 'started', JSON.stringify(reply))
    const frames = []
    for (const step of steps) {
      let result
      if (step === 'restart') {
        await server.stop()
        await open()
        await server.command({}) // drain any startup traces, without a lookup
        result = {reply:null}
      } else if (step === 'answers') result = await server.command({op:'answers', all:true})
      else {
        assert.match(step.call, /^@[^\r\n]+$/)
        result = await server.command({op:'line', text:step.call})
      }
      frames.push({...result, ...await limit(snapshot(), 'Feedback journals')})
    }
    await server.stop()
    server = undefined
    return frames
  } finally {
    try { await server?.stop(true) }
    finally { await rm(root, {recursive:true, force:true}) }
  }
}
