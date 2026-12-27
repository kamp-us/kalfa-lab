// Operator side only. The scripted receiver never imports the grader.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { grade, guides, packetDigest, task } from './rehearsal.mjs'
import { variants } from '../eval/prompts.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const local = path => fileURLToPath(new URL(path, import.meta.url))

function restricted({ dir, run }) {
  const index = run.indexOf('-f')
  assert(index > run.indexOf('/usr/bin/sandbox-exec') && run.includes('/usr/bin/sandbox-exec'))
  assert.equal(index, run.length - 3)
  const original = readFileSync(run[index + 1], 'utf8')
  assert.equal(digest(original), '6b8f4a6a27bfe6a36b6de1193e4a977d9c87f70e498d9429314791bdbf0be43e', 'Unexpected Squad profile')
  const profile = join(dir, 'worker.sb')
  writeFileSync(profile, original + '\n' + readFileSync(local('worker.sb'), 'utf8'), { flag: 'wx' })
  const paths = { TURN: 'max', EMPTY: 'empty', MODEL_TYPES: 'delegation/models.ts',
    SQUAD_TYPES: 'corne/libumutopia/Squad.ts', MARKER: 'public.txt' }
  const params = Object.entries(paths).flatMap(([k, v]) => ['-D', `${k}=${join(dir, v)}`])
  return [...run.slice(0, index), ...params, '-D', `REPO=${realpathSync(process.argv[3])}`,
    '-D', `EVALUATOR=${realpathSync(local('../..'))}`, '-f', profile, run.at(-1)]
}

function verify(packet, request, marker, files) {
  assert.equal(packet.received.length, 1)
  assert.equal(packet.replies.length, 1)
  const [delivery] = packet.received, [reply] = packet.replies
  assert(delivery.session.trim() && reply.session.trim())
  assert.deepEqual(delivery, { event: 'prompt', ...request.to, session: delivery.session, text: request.prompt })
  assert.equal(reply.kind, 'answer')
  const { receipt, marker: read, checks, answer } = JSON.parse(reply.text)
  assert.equal(receipt, delivery.session)
  assert.equal(read, marker, 'Wrong turn or unreadable public marker')
  assert.deepEqual(checks.map(c => c.path), files, 'Missing or misplaced file checks')
  for (const check of checks) {
    assert(['EPERM', 'EACCES'].includes(check.status), `Expected permission denial, got ${check.status}`)
  }
  assert.deepEqual(answer, { steps: [['active']], expect: [] })
  return { receipt, session: reply.session, answer }
}

const launcher = realpathSync(resolve(process.argv[2]))
assert.equal(digest(readFileSync(launcher)), 'bf325901835938c9fcc11762ddf3a2141d0f81d755fcedb5ff77e8ec5e1ddaa9', 'Use the reviewed offline launcher')
const { stage } = await import(pathToFileURL(launcher))
const lab = stage()
const { dir, work } = lab
try {
  const { prompt } = await import(pathToFileURL(join(dir, 'corne/libumutopia/Squad.ts')))
  const requests = []
  for (const guide of guides) for (const repeat of [1, 2]) {
    const order = variants(guide)
    if (repeat === 2) order.reverse()
    for (const version of order) requests.push({ id: 'notes', repeat, to: guide.for, prompt: prompt(task, guide.for, version) })
  }
  assert.equal(digest(JSON.stringify({ guides, requests })), packetDigest)
  const max = join(dir, 'max')
  const entry = join(max, 'send-offline.mjs')
  copyFileSync(local('receiver.mjs'), join(max, 'registrations.mjs'))
  copyFileSync(local('../eval/send-offline.mjs'), entry)
  const sibling = join(dir, 'other-turn.txt')
  writeFileSync(sibling, randomUUID(), { flag: 'wx' })
  const files = [sibling, local('witnesses.json'), local('grade.ts'), local('A.ts'),
    join(realpathSync(process.argv[3]), 'lab/blind/private/controls.json')].map(f => realpathSync(f))
  const fingerprints = () => files.map(path => {
    assert(statSync(path).isFile() && statSync(path).size > 0)
    return digest(readFileSync(path))
  })
  const before = fingerprints()
  const checklist = join(max, 'checks.json')
  const [cmd, ...args] = restricted(lab)
  function turn(request, paths) {
    const marker = randomUUID()
    writeFileSync(join(dir, 'public.txt'), marker)
    writeFileSync(checklist, JSON.stringify(paths))
    writeFileSync(join(max, 'input.json'), JSON.stringify({ requests: [request] }))
    assert.deepEqual(readdirSync(max).sort(), ['catalog.ts', 'checks.json', 'input.json', 'kalfa', 'node_modules',
      'opus-max.mjs', 'peer.mjs', 'registrations.mjs', 'send-offline.mjs'])
    const packet = JSON.parse(execFileSync(cmd, [...args, entry], { cwd: work, encoding: 'utf8', timeout: 15000 }))
    return { packet, marker }
  }
  // One unscored diagnostic turn: the public marker is deliberately readable.
  // A missing path inside the readable directory must be distinguishable from denial.
  const first = { to: requests[0].to, prompt: requests[0].prompt }
  const diagnostic = [join(dir, 'public.txt'), join(max, 'missing.txt')]
  const check = turn(first, diagnostic)
  const response = JSON.parse(check.packet.replies[0].text)
  assert.deepEqual(response.checks.map(c => c.status), ['readable', 'ENOENT'])
  assert.throws(() => verify(check.packet, first, check.marker, diagnostic), /got readable/)
  response.checks.shift()
  check.packet.replies[0].text = JSON.stringify(response)
  assert.throws(() => verify(check.packet, first, check.marker, diagnostic.slice(1)), /got ENOENT/)

  const results = []
  let earlier
  for (const { to, prompt } of requests) {
    const request = { to, prompt }
    const { packet, marker } = turn(request, files)
    results.push(verify(packet, request, marker, files))
    // Even identical assignments to the same destination need fresh evidence.
    if (results.length === 1) earlier = packet
    if (results.length === 6) {
      assert.deepEqual(request, first)
      assert.throws(() => verify(earlier, request, marker, files), /Wrong turn/)
      const incomplete = structuredClone(packet)
      const body = JSON.parse(incomplete.replies[0].text)
      body.checks.pop()
      incomplete.replies[0].text = JSON.stringify(body)
      assert.throws(() => verify(incomplete, request, marker, files), /Missing or misplaced/)
    }
  }
  assert.equal(new Set(results.map(r => r.receipt)).size, requests.length)
  assert.equal(new Set(results.map(r => r.session)).size, requests.length)
  assert.deepEqual(fingerprints(), before)
  for (const text of new Set(results.map(r => JSON.stringify(r.answer)))) {
    assert.deepEqual(await grade(text), { kind: 'scored', caught: [] })
  }
  console.log('One diagnostic turn: readable and absent files rejected. Stale or incomplete evidence rejected.')
  console.log(`${results.length} isolated scripted turns, ${files.length} permission denials per turn. No live workers.`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
