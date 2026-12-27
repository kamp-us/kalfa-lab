import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { variants } from './prompts.mjs'

const { id, task, guides, responses, grade, hit, expected, packetDigest, positive } = process.argv[3] === 'blind'
  ? await import('../blind/rehearsal.mjs') : await import('./rehearsal.mjs')

// The caller explicitly supplies a trusted local copy of the offline launcher.
const { stage } = await import(pathToFileURL(resolve(process.argv[2])))
const { dir, work, run } = stage()
try {
  const { prompt, assess, same } = await import(pathToFileURL(join(dir, 'corne/libumutopia/Squad.ts')))
  const plan = [{ id, task }]
  const requests = [], answers = []
  for (const guide of guides) for (const repeat of [1, 2]) {
    const order = variants(guide)
    if (repeat === 2) order.reverse()
    for (const variant of order) {
      const to = guide.for
      requests.push({ id, repeat, to, prompt: prompt(task, to, variant) })
      answers.push(responses[repeat - 1])
    }
  }
  if (id === 'notes') {
    const bytes = JSON.stringify({ guides, requests })
    assert.equal(createHash('sha256').update(bytes).digest('hex'), packetDigest, 'Scripted prompts changed')
  }
  assert.throws(() => prompt(task, guides[0].for, variants(guides[1])[2]))
  const max = join(dir, 'max')
  copyFileSync(new URL('scripted.mjs', import.meta.url), join(max, 'registrations.mjs'))
  const entry = join(max, 'send-offline.mjs')
  copyFileSync(new URL('send-offline.mjs', import.meta.url), entry)
  writeFileSync(join(max, 'input.json'), JSON.stringify({
    requests, answers, models: guides.map(g => g.for.model),
  }), { flag: 'wx' })
  const [cmd, ...args] = run
  const packet = JSON.parse(execFileSync(cmd, [...args, entry], { cwd: work, encoding: 'utf8' }))

  // Local and receiving session IDs are separate. Check uniqueness across all batches.
  function match({ received, replies }) {
    for (const rows of [received, replies]) {
      assert.equal(rows.length, requests.length)
      assert(rows.every(row => row.session.trim()))
      assert.equal(new Set(rows.map(row => row.session)).size, requests.length)
    }
    return requests.map((request, i) => {
      assert(same(request.to, received[i]))
      assert.equal(received[i].text, request.prompt)
      assert.equal(replies[i].kind, 'answer')
      const { receipt, answer } = JSON.parse(replies[i].text)
      assert.equal(receipt, received[i].session, 'Reply belongs to another receiving session')
      assert.deepEqual(answer, answers[i])
      return { ...request, result: { ...replies[i], text: JSON.stringify(answer) } }
    })
  }
  const samples = match(packet)
  const swapped = structuredClone(packet)
  ;[swapped.replies[0], swapped.replies[1]] = [swapped.replies[1], swapped.replies[0]]
  assert.throws(() => match(swapped), /another receiving session/)
  const bad = structuredClone(packet)
  bad.received.at(-1).session = bad.received[0].session
  assert.throws(() => match(bad))
  assert.throws(() => match({ ...packet, replies: packet.replies.slice(1) }))

  function outcome(mark) {
    assert.equal(mark?.kind, 'scored', 'Only a scored answer can be a hit or miss')
    return hit(mark) ? undefined : 'miss'
  }
  for (const kind of ['invalid', 'false alarm']) {
    assert.throws(() => outcome({ kind }), assert.AssertionError)
  }
  // Local positive control only. Never copy the private witness into the staged scripts.
  if (id === 'notes') assert.equal(outcome(await grade(JSON.stringify(positive))), undefined)
  const marks = new Map()
  for (const { result: { text } } of samples) {
    if (!marks.has(text)) marks.set(text, await grade(text))
  }
  for (const guide of guides) for (const variant of variants(guide)) {
    const to = guide.for
    const batch = samples.filter(s => same(s.to, to) && s.prompt === prompt(task, to, variant))
    const score = rows => assess(plan, 2, to, variant, rows, (_, text) => outcome(marks.get(text)))
    const report = score(batch)
    assert.equal(report.kind, 'checked')
    assert.equal(report.passed, expected.filter(x => x === undefined).length)
    assert.deepEqual(report.grades.map(g => g.failure), expected)
    assert.equal(score(batch.slice(1)).kind, 'untested')
    assert.equal(score([{ ...batch[0], prompt: 'changed' }, batch[1]]).kind, 'untested')
    assert.equal(score([batch[0], { ...batch[1], result: { kind: 'unknown' } }]).kind, 'untested')
  }
  console.log(`${samples.length} scripted turns, ${guides.length} guide drafts x 3 prompts x 2 repeats.`)
  console.log(`Each ${id} batch: ${expected.map(x => x ?? 'hit').join(', ')}. No live model scores.`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
