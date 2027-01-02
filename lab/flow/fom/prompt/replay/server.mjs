import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Effect } from 'effect'
import { open } from '@kalfa/program/lab'
import { journal, Listener, liveListener, log, perform } from '../../composition/programs.mjs'
import { applied } from './observer.mjs'

const root = await mkdtemp(join(tmpdir(), 'room-replay-'))
const room = join(root, 'room')
const path = './exports/mix.wav'
const options = {cwd:import.meta.dirname, encoding:'utf8', timeout:15000, killSignal:'SIGKILL'}
const args = dir => ['../serve.mjs', dir, '../../remind/remind.fab']

function run(argv, input) {
  const child = spawnSync(process.execPath, argv, {...options, input})
  if (child.error) throw child.error
  assert.equal(child.signal, null, child.stderr)
  return child
}

function client(text) {
  const child = run(['../client.mjs', room, '--room'], text + '\n')
  assert.equal(child.status, 0, child.stderr)
  return JSON.parse(child.stdout)
}

async function serve(dir, cut, action) {
  const preload = join(root, 'observe.mjs')
  const observer = new URL('./observer.mjs', import.meta.url)
  await writeFile(preload, `import { observe } from ${JSON.stringify(observer.href)}\nobserve(process.argv[2], '${cut}')\n`)
  const host = spawn(process.execPath, ['--import', pathToFileURL(preload).href, ...args(dir)], {cwd:import.meta.dirname})
  const closed = once(host, 'close')
  const lines = createInterface({input:host.stdout})
  const timeout = once(AbortSignal.timeout(30000), 'abort').then(() => { throw Error('Server timed out') })
  let stderr = ''
  host.stderr.on('data', bytes => { stderr += bytes })
  try {
    const [ready] = await Promise.race([once(lines, 'line'), closed, timeout])
    assert.equal(ready, 'ready', stderr)
    action()
    if (cut === 'clean') host.kill('SIGTERM')
    assert.deepEqual(await Promise.race([closed, timeout]), cut === 'clean' ? [0,null] : [null,'SIGKILL'], stderr)
  } finally {
    if (host.exitCode === null && !host.signalCode) host.kill('SIGKILL')
    await closed
  }
}

async function check(ids) {
  const records = (await readFile(join(room,'witness'), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  const sends = records.filter(row => row.operation)
  assert.deepEqual(sends.map(row => row.operation), ids.flatMap(() => ['review','receive']))
  const steps = applied(await log(room, 'listener', Listener))
  assert.deepEqual(records.filter(row => row.cut), [{cut:'listener', request:steps[0].cmd.id}])
  // Read committed output only with the server stopped, not from the scan reply.
  const inbox = await perform(Effect.gen(function* () {
    const host = yield* open(Listener, liveListener(room), journal(room, 'listener'))
    return yield* host.client().outputs.entries
  }))
  assert.deepEqual(inbox, steps.map(step => step.cmd.input))
  assert.deepEqual(inbox, sends.filter(row => row.operation === 'receive').map(row => row.input))
  assert.deepEqual(inbox.map(row => row.ids), ids)
  assert.ok(inbox.every(row => row.path === path && row.change))
  assert.equal(new Set(inbox.map(row => row.change)).size, ids.length)
  return inbox
}

try {
  await serve(room, 'listener', () => {
    const other = run(args(room))
    assert.equal(other.status, 1)
    assert.match(other.stderr, /already locked/)
    assert.equal(client('remind with { book: @mine } as today').kind, 'started')
    assert.equal(client(`@mine:save --text "${path}: first"`).id, 7)
    const lost = run(['../client.mjs', room, '--scan', path])
    assert.equal(lost.status, 1, lost.stderr)
    assert.equal(lost.stdout, '')
  })
  const first = await check([[7]])
  console.log('live contender refused; SIGKILL after applied receive; inbox [7]')
  await serve(room, 'clean', () => {})
  assert.deepEqual(await check([[7]]), first)
  await serve(room, 'clean', () => {
    assert.equal(client(`@mine:save --text "${path}: second"`).id, 8)
    const scan = run(['../client.mjs', room, '--scan', path])
    assert.equal(scan.status, 0, scan.stderr)
    assert.equal(JSON.parse(scan.stdout).kind, 'scan')
  })
  const inbox = await check([[7],[7,8]])
  assert.deepEqual(inbox[0], first[0])
  console.log('two reopens; two reviews and receives; inbox [7], [7,8]')

  // A v1 job saved the source and caller but no member IDs or forward
  // request. A lost delivery marker must not lock it out of both servers.
  const rejected = join(root,'rejected')
  await cp(room,rejected,{recursive:true})
  const marker = join(rejected,'.fabsh'), job = join(rejected,'job.json')
  const history = join(rejected,'progress.json')
  const {file:source,caller} = JSON.parse(await readFile(job,'utf8'))
  const prior = JSON.parse(await readFile(history,'utf8')).filter(([key]) => JSON.parse(key)[0] !== 'forward')
  assert.equal(JSON.parse(prior.at(-1)[0])[0],'delivered')
  const oldJob = JSON.stringify({file:source,caller}), pending = JSON.stringify(prior.slice(0,-1))
  await writeFile(marker,'fabsh lab room 1\n')
  await writeFile(job,oldJob)
  await writeFile(history,pending)
  const original = await log(rejected,'listener',Listener)
  for (let attempt = 0; attempt < 2; attempt++) {
    const refusal = run(args(rejected))
    assert.equal(refusal.status,1)
    assert.match(refusal.stderr,/Unconfirmed event from an older job/)
    assert.equal(await readFile(marker,'utf8'),'fabsh lab room 1\n')
    assert.equal(await readFile(job,'utf8'),oldJob)
    assert.equal(await readFile(history,'utf8'),pending)
    assert.deepEqual(await log(rejected,'listener',Listener),original)
    // The old server must still be able to acquire its directory lock.
    await mkdir(join(rejected,'.writer'))
    await rmdir(join(rejected,'.writer'))
  }
  await writeFile(history,JSON.stringify(prior))
  await serve(rejected,'clean',() => {})
  assert.equal(await readFile(marker,'utf8'),'fabsh lab room 2\n')
  assert.deepEqual(await log(rejected,'listener',Listener),original)
  console.log('Two refused upgrades preserved v1 and released its lock. Completed history upgraded without redelivery.')

  // Never take a v1 writer's directory. But a kill between taking the
  // upgrade lock and publishing the new marker must not strand the room.
  const legacy = join(root,'old')
  await mkdir(legacy,{mode:0o700})
  await writeFile(join(legacy,'.fabsh'),'fabsh lab room 1\n')
  await mkdir(join(legacy,'.writer'))
  const contender = run(args(legacy))
  assert.equal(contender.status,1)
  assert.match(contender.stderr,/already locked/)
  await rmdir(join(legacy,'.writer'))
  // The first kill leaves v1 plus a staged marker. Interrupt its recovery
  // just after publication, while the old lock name is still reserved.
  const interrupt = join(root,'interrupt.mjs')
  for (const published of [false,true]) {
    await writeFile(interrupt,`import fs from 'node:fs'
      import {syncBuiltinESMExports} from 'node:module'
      const rename = fs.renameSync
      fs.renameSync = (a,b) => {
        if (b !== '.fabsh') return rename(a,b)
        if (${published}) rename(a,b)
        process.kill(process.pid,'SIGKILL')
      }
      syncBuiltinESMExports()`)
    const killed = spawnSync(process.execPath,['--import',pathToFileURL(interrupt).href,...args(legacy)],options)
    assert.ifError(killed.error)
    assert.equal(killed.signal,'SIGKILL')
    assert.equal(await readFile(join(legacy,'.fabsh'),'utf8'),`fabsh lab room ${published ? 2 : 1}\n`)
  }
  await serve(legacy,'clean',() => {})
  assert.equal(await readFile(join(legacy,'.fabsh'),'utf8'),'fabsh lab room 2\n')
  console.log('Occupied v1 refused; kills before and after changing the marker did not strand the room.')

  // Separate initialized room: an unrelated file is not a stale socket.
  const other = join(root, 'other')
  await serve(other, 'clean', () => {})
  const file = join(other, 'room.sock')
  await writeFile(file, 'keep', {flag:'wx'})
  assert.equal(run(args(other)).status, 1)
  assert.equal(await readFile(file, 'utf8'), 'keep')
} finally {
  await rm(root, {recursive:true, force:true})
}
