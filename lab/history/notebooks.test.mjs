import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Effect } from 'effect'
import { memoryJournal } from '@kampus/tea/mem'
import { fileJournal } from '@kampus/tea/node'
import { open } from '@kalfa/program/lab'
import { Notes, NotesLive } from '../../examples/notes/whole/Notes.ts'
import { CanRead, Load } from '../../examples/notes/whole/Theme.ts'
import { History, using } from './history.ts'
import { project } from './facts.mjs'
import { agreesWith } from './outcome.laws.ts'

const scoped = work => Effect.runPromise(Effect.scoped(Effect.gen(work)))
const disk = dir => fileJournal(dir, { fenced: true })
async function read(store) {
  const log = await store.read('["Notes","log"]', 0)
  assert.equal(log._tag, 'read')
  return log.entries
}

function save(dir, id = '007', text = 'check src/cart.ts') {
  return scoped(function* () {
    const store = disk(dir)
    const host = yield* open(Notes, NotesLive, store).pipe(
      Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => 'dark'))
    const birth = yield* Effect.promise(() => read(store))
    const { notebook } = JSON.parse(birth[0].record).record.state
    const input = { text }
    const reply = yield* host.client(id).operations.save(input)
    return { notebook, id, operation: 'save', input, outcome: { kind: 'success', reply } }
  })
}

// Neither the expected notebook nor the report comes from the caller's receipt.
async function inspect(dir) {
  const facts = project(await read(disk(dir)))
  return scoped(function* () {
    const observer = yield* open(History, using(facts.notebook, Effect.succeed(facts)), memoryJournal({ fenced: true }))
    return yield* observer.client().outputs.outcomes
  })
}

function saved(id, text, number) {
  const reply = { id: number, text }
  const outcome = { kind: 'success', reply, events: [{ name: 'saved', data: reply }] }
  return { id, operation: 'save', input: { text }, outcome }
}

test('identical Save receipts belong to different notebooks on disk', async t => {
  const dirs = ['a', 'b'].map(name => mkdtempSync(join(tmpdir(), `notes-${name}-`)))
  t.after(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })))
  const [a, b] = dirs
  const first = await save(a)
  const second = await save(b)
  assert.notEqual(first.notebook, second.notebook)
  assert.deepEqual(first.outcome.reply, { id: 7, text: 'check src/cart.ts' })
  assert.deepEqual(second, { ...first, notebook: second.notebook })

  // Both Notes hosts are closed. Read in reverse order, then read B again.
  const right = await inspect(b)
  const left = await inspect(a)
  assert.deepEqual(left.calls, right.calls)
  assert.equal(agreesWith(first, left), 'pass')
  assert.equal(agreesWith(second, right), 'pass')
  assert.equal(agreesWith(first, right), 'inconclusive')
  assert.equal(agreesWith(second, left), 'inconclusive')
  assert.deepEqual(await inspect(b), right)

  // Equal histories cannot expose swapped call lists under correct notebook names.
  const extra = await save(b, '7', 'check tests')
  assert.equal(extra.notebook, second.notebook)
  assert.deepEqual(extra.outcome.reply, { id: 8, text: 'check tests' })
  const after = await inspect(b)
  assert.equal(after.kind, 'found')
  assert.deepEqual(after.calls.map(c => c.id), ['007', '7'])
  assert.equal(agreesWith(second, after), 'pass')
  assert.equal(agreesWith(extra, after), 'pass')
  assert.equal(agreesWith(first, after), 'inconclusive')
  assert.deepEqual(await inspect(a), left)
  assert.deepEqual(await inspect(b), after)

  // Same request ID and note number, different text. A cache keyed by either leaks B into A.
  const other = await save(a, '7', 'check styles')
  const shared = saved('007', 'check src/cart.ts', 7)
  const callsA = [shared, saved('7', 'check styles', 8)]
  const callsB = [shared, saved('7', 'check tests', 8)]
  const reportA = await inspect(a)
  assert.deepEqual(reportA, { kind: 'found', notebook: first.notebook, calls: callsA })
  assert.equal(agreesWith(other, reportA), 'pass')
  assert.equal(agreesWith(extra, reportA), 'inconclusive')
  assert.deepEqual(await inspect(b), { kind: 'found', notebook: second.notebook, calls: callsB })
  assert.equal(agreesWith(other, after), 'inconclusive')

  // Even ID plus input is unsafe: the same Save can return different note numbers.
  await save(a, 'only-a', 'check imports')
  await save(a, 'again', 'check src/cart.ts')
  await save(b, 'again', 'check src/cart.ts')
  assert.deepEqual((await inspect(a)).calls, [
    ...callsA, saved('only-a', 'check imports', 9), saved('again', 'check src/cart.ts', 10),
  ])
  assert.deepEqual((await inspect(b)).calls, [...callsB, saved('again', 'check src/cart.ts', 9)])
})
