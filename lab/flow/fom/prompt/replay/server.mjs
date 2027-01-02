import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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
