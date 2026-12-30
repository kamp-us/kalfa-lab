import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { Effect } from 'effect'
import { localPrograms, startScript } from './host.ts'

const source = `from . use feedback, repair, checks
feedback as pr
repair as fix
checks as check
on @pr#commented ( -> @fix:propose -> @check:verify on NeedsDecision -> @pr:flag )`
const first = { id: 'one', revision: 'a', body: 'review', url: 'pr' }
const next = { ...first, id: 'two', revision: 'b' }

function job(t) {
  const dir = mkdtempSync(join(import.meta.dirname, 'guard-'))
  let unexpected
  t.after(async () => {
    try { await unexpected } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  const calls = []
  function open(item, { text = source, path = '/work/x.fab', from = '/work' } = {}) {
    const services = {
      prepare() { calls.push('prepare'); return Effect.succeed('patch') },
      inspect() { calls.push('inspect'); return Effect.succeed({ verdict: 'verified', evidence: 'ok' }) },
      observe() { calls.push('observe') },
    }
    const room = { ...localPrograms(services), 'x.fab': text, 'y.fab': text }
    const tree = { '/work': room, '/other': room }
    return startScript(dir, item, services, { tree, path, from }, (alias, journal) => {
      calls.push(alias)
      return journal
    })
  }
  function refuse(item, change) {
    calls.length = 0
    assert.throws(() => unexpected = open(item, change), error => Error.isError(error) &&
      Object.getPrototypeOf(error) === Error.prototype && (!change || error.message.includes('script changed')))
    assert.deepEqual(calls, [])
  }
  return { dir, open, refuse }
}

test('even a comment-only edit stops a new item before opening any notebook', async t => {
  const { open, refuse } = job(t)
  const saved = await open(first)
  refuse(next, { text: `// edited\n${source}` })
  assert.deepEqual(await open(undefined, { from: '/other' }), saved)
  assert.deepEqual((await open(next)).statuses, ['done', 'done'])
})

test('an itemless first open fixes both the room and filename of the script', async t => {
  const { open, refuse } = job(t)
  await open()
  refuse(undefined, { path: '/work/y.fab' })
  refuse(next, { path: '/other/x.fab' })
  assert.deepEqual((await open(first)).statuses, ['done'])
})

test('a nonempty unmarked job cannot be claimed by a script', t => {
  const { dir, refuse } = job(t)
  writeFileSync(join(dir, 'old'), 'existing data')
  refuse(first)
  assert.deepEqual(readdirSync(dir), ['old'])
})
