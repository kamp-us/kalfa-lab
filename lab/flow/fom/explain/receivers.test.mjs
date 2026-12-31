import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileJournal } from '@kampus/tea/node'
import { outcomes } from '../../../history/history.ts'
import { project } from '../../../history/facts.mjs'
import { read, runIn } from './replay.mjs'
import { format } from './explain.ts'
import { explainsDraft } from './Draft.laws.ts'

const source = readFileSync(new URL('../original/draft.fab', import.meta.url), 'utf8').split('\n')
function at(expression) {
  const index = source.findIndex(line => line.includes(expression))
  assert.notEqual(index, -1)
  return { _tag: 'repo', path: 'draft.fab', line: index + 1, column: source[index].indexOf(expression) + 1 }
}

for (const text of [' ', 'check src/cart.ts']) {
  const rejected = text === ' '
  const mark = rejected ? 'markInvalid' : 'markSaved'
  test(`caller learns the answer later than Notes and then waits on ${mark}`, async t => {
    const root = mkdtempSync(join(tmpdir(), 'reported-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const run = runIn(root)
    const traffic = () => readFileSync(join(root, 'activity'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    const attempts = kind => traffic().filter(([type]) => type === kind).map(([, key, r]) => [key, r.id])
    const files = () => readdirSync(root, { withFileTypes: true }).filter(f => f.isFile())
      .map(f => [f.name, readFileSync(join(root, f.name), 'utf8')])
    async function book(key) {
      const name = key === 'editor' ? 'Editor' : 'Notes'
      const store = fileJournal(join(root, key), { fenced: true })
      const log = await store.read(JSON.stringify([name, 'log']), 0)
      assert.equal(log._tag, 'read')
      const facts = project(log.entries), report = outcomes(facts.notebook, facts)
      assert.equal(report.kind, 'found')
      return { ...report, entries: log.entries }
    }
    const books = () => Promise.all(['A', 'B', 'editor'].map(book))
    async function check(expected) {
      const before = await books(), local = files()
      const live = read(root, 'd')
      assert.equal(explainsDraft(expected, live), 'pass')
      const copy = JSON.parse(JSON.stringify(live))
      assert.equal(explainsDraft(expected, copy), 'pass')
      assert.equal(format(copy), format(live))
      const lines = format(live).split('\n')
      const recipient = expected.phase === 'before-recovery' ? expected.save : expected.editor
      assert.deepEqual(lines.filter(line => line.startsWith('Original recipient:')), expected.phase === 'done'
        ? [] : [`Original recipient: ${recipient.notebook}`])
      if (expected.phase !== 'before-recovery') {
        assert.equal(lines[1], `draft.fab:3:13  @mine:save ${rejected ? 'returned InvalidNote' : 'succeeded'}.`)
        const action = `@editor:${mark}`
        const result = expected.phase === 'done' ? `${action} succeeded.` : `Waiting for confirmation of ${action}.`
        assert.equal(lines[rejected ? 3 : 2], `draft.fab:${rejected ? '9:8' : '5:13'}  ${result}`)
      }
      assert.deepEqual(read(root, 'd'), copy)
      assert.deepEqual(files(), local)
      assert.deepEqual(await books(), before)
      return copy
    }
    assert.equal(read(root, 'd'), undefined)
    assert.equal(run('draft', 'd', 'A', 'lost', text), 'pending')
    const [a, b, empty] = await books()
    assert.deepEqual([a.calls.length, b.calls.length, empty.calls.length], [1, 0, 0])
    const [note] = a.calls
    assert.deepEqual(note.input, { text })
    assert.equal(note.outcome.kind, rejected ? 'refusal' : 'success')
    assert.deepEqual(note.outcome.reply, rejected ? { _tag: 'InvalidNote' } : { id: 7, text })
    const save = { notebook: a.notebook, id: note.id, operation: note.operation,
      answer: rejected ? note.outcome.reply._tag : 'success' }
    const first = { occurrence: 'd', save, saveAt: at('@mine:save'), phase: 'before-recovery' }
    const waiting = await check(first)
    assert.doesNotMatch(JSON.stringify(waiting), /InvalidNote|markSaved|markInvalid|cart\.ts/)
    assert.equal(run('restore', 'd', 'B', 'offline'), 'pending')
    assert.deepEqual(await check(first), waiting)
    assert.deepEqual(attempts('lookup'), [])

    assert.equal(run('restore', 'd', 'B', 'lost-editor'), 'pending')
    const [stillA, stillB, e] = await books()
    assert.deepEqual([stillA, stillB], [a, b])
    assert.equal(e.calls.length, 1)
    const [call] = e.calls
    assert.equal(call.operation, mark)
    assert.deepEqual(call.input, rejected ? { draftId: 'draft-d' } : { draftId: 'draft-d', noteId: 7 })
    assert.equal(call.outcome.kind, 'success')
    assert.equal(call.outcome.reply, true)
    const editor = { notebook: e.notebook, id: call.id, operation: call.operation }
    const second = { ...first, phase: 'editor-wait', editor, editorAt: at(`@editor:${mark}`), handlerAt: at('on InvalidNote') }
    const pending = await check(second)
    assert.equal(explainsDraft(second, waiting), 'fail')
    assert.equal(explainsDraft(first, pending), 'fail')
    assert.equal(explainsDraft(second, undefined), 'inconclusive')
    const attemptsSoFar = [['A', note.id], ['editor', call.id]]
    assert.deepEqual(attempts('send'), attemptsSoFar)
    assert.deepEqual(attempts('lookup'), [attemptsSoFar[0]])
    for (const mode of ['live', 'offline']) {
      assert.equal(run('restore', 'd', 'B', mode), 'done')
      const done = await check({ ...second, phase: 'done' })
      assert.doesNotMatch(format(done), /waiting|could repeat/i)
      assert.deepEqual(attempts('lookup'), attemptsSoFar)
      assert.deepEqual(attempts('send'), attemptsSoFar)
      assert.deepEqual(traffic().filter(([kind]) => kind === 'entered'), [['entered', 'A', { text }]])
      assert.deepEqual(await books(), [a, b, e])
    }
  })
}
