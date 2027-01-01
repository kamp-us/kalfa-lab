import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileJournal } from '@kampus/tea/node'
import { project } from '../history/facts.mjs'
import { outcomes } from '../history/history.ts'
import { openInbox } from './inbox.mjs'

const lines = text => text.trim().split('\n').map(line => JSON.parse(line))
function run(script, args, status, requests) {
  const child = spawnSync(process.execPath, [join(import.meta.dirname, script), ...args], {
    encoding: 'utf8', timeout: 30000,
    stdio: [requests ? 'pipe' : 'ignore', 'pipe', 'pipe'], input: JSON.stringify(requests),
  })
  if (child.error) throw child.error
  if (child.status !== status) throw Error(`${script} ${args.join(' ')} exited ${child.status}: ${child.stderr}\n${child.stdout}`)
  return lines(child.stdout)
}

for (const cut of [false, true]) test(`FIFO restart, after-answer cut: ${cut}`, async t => {
  const root = mkdtempSync('./restart-')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const receiver = (slot, phase, status = 0, input) => run('receiver.mjs', [root, slot, phase], status, input)
  const init = slot => {
    const rows = receiver(slot, 'init')
    const { recipient } = rows[0]
    assert.deepEqual(rows, [{ recipient, saved: [] }])
    return recipient
  }
  const recipient = init('A'), other = init('B')
  assert.notEqual(recipient, other)
  const seven = { number: 7, text: 'The kick disappears at bar 33.' }
  const eight = { number: 8, text: 'Correction: bar 35.' }
  const z = { recipient, sender: 'one', id: 'z', input: { note: seven } }
  const a = { recipient, sender: 'two', id: 'a', input: { note: eight } }
  const success = note => ({
    kind: 'success', reply: note.number, events: [{ name: 'received', data: note }],
  })
  const call = ({ id, input }, outcome) => ({ id, operation: 'notify', input, outcome })
  const committed = [call(z, success(seven)), call(a, success(eight))]
  async function check(slot, notebook, pending, calls) {
    assert.deepEqual(openInbox(root, notebook).pending(), pending)
    const log = await fileJournal(join(root, slot), { fenced: true }).read('["Feedback","log"]', 0)
    assert.equal(log._tag, 'read')
    assert.deepEqual(outcomes(notebook, project(log.entries)), { kind: 'found', notebook, calls })
  }
  const entries = [['A', 'hold', seven]], dispatches = [['hold', z]]
  function traces() {
    for (const [file, expected] of Object.entries({ entries, dispatches })) {
      assert.deepEqual(lines(readFileSync(join(root, file), 'utf8')), expected, file)
    }
  }
  assert.deepEqual(receiver('A', 'hold', 73, [z, a]), [{ accepted: 'z' }, { id: 'a', result: 'accepted' }])
  await check('A', recipient, [z, a], [call(z, { kind: 'unanswered' })])
  assert.deepEqual(receiver('B', 'reopen'), [{ recipient: other, saved: [] }])
  await check('B', other, [], [])
  traces()

  const first = { id: 'z', answer: 7 }, second = { id: 'a', answer: 8 }
  entries.push(['A', cut ? 'after-answer' : 'recover', seven])
  if (cut) {
    assert.deepEqual(receiver('A', 'after-answer', 74), [first])
    dispatches.push(['after-answer', z])
    await check('A', recipient, [z, a], committed.slice(0, 1))
    traces()
  }
  const state = { recipient, saved: [seven, eight] }
  assert.deepEqual(receiver('A', 'recover'), [first, second, state])
  entries.push(['A', 'recover', eight])
  dispatches.push(['recover', z], ['recover', a])
  await check('A', recipient, [], committed)
  traces()
  assert.deepEqual(receiver('B', 'reopen2'), [{ recipient: other, saved: [] }])
  await check('B', other, [], [])
  for (const phase of ['reopen1', 'reopen2']) {
    assert.deepEqual(receiver('A', phase), [state])
    await check('A', recipient, [], committed)
    traces()
  }
})

test('bare host encoded 8 but never entered or committed it', () => {
  const rows = run('baseline.mjs', [], 0).map(({ pid, head, ...row }) => row)
  const reopened = {
    saved: [7], calls: ['7'], answers: [{ id: '7', kind: 'step_ok', applied: true }],
    entries: ['held:7', 'reopen1:7'],
  }
  assert.deepEqual(rows, [
    { phase: 'held', input8Read: true, settled: [], calls: ['7'], answers: [], entries: ['held:7'] },
    { phase: 'reopen1', ...reopened }, { phase: 'reopen2', ...reopened },
  ])
})
