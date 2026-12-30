import assert from 'node:assert/strict'
import fs, { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { Effect } from 'effect'
import { localPrograms, startScript } from './host.ts'

const source = `from . use feedback, repair, checks
feedback as pr
repair as fix
checks as check
checks as backup
on @pr#commented (
  -> @fix:propose
  -> @check:verify
  on NeedsDecision -> @pr:flag
)`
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
    return startScript(dir, item, { observe: services.observe }, { tree, path, from }, (alias, journal) => {
      calls.push(alias)
      assert.ok(readFileSync(join(dir, '.script')).length > 0)
      return journal
    })
  }
  function refuse(item, change) {
    calls.length = 0
    assert.throws(() => unexpected = open(item, change), error => Error.isError(error) &&
      Object.getPrototypeOf(error) === Error.prototype && (!change || /script changed/i.test(error.message)))
    assert.deepEqual(calls, [])
  }
  return { dir, open, refuse, calls }
}

test('even a comment-only edit stops a new item before opening any notebook', async t => {
  const { open, refuse } = job(t)
  const saved = await open(first)
  refuse(next, { text: `// edited\n${source}` })
  assert.deepEqual(await open(undefined, { from: '/other' }), saved)
  assert.deepEqual((await open(next)).statuses, ['done', 'done'])
})

test('changing only a comment or a target inside the handler cannot admit a new item', async t => {
  const { open, refuse } = job(t)
  const saved = await open(first)
  refuse(next, { text: source.replace('  -> @check', '  // edited\n  -> @check') })
  refuse(next, { text: source.replace('@check:verify', '@backup:verify') })
  assert.deepEqual(await open(), saved)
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
  writeFileSync(join(dir, '.script.next'), 'partial')
  refuse(first)
  assert.deepEqual(readdirSync(dir).sort(), ['.script.next', 'old'])
})

test('a pending file never replaces an existing mismatched marker', t => {
  const { dir, refuse } = job(t)
  const marker = join(dir, '.script')
  writeFileSync(marker, '')
  writeFileSync(join(dir, '.script.next'), JSON.stringify(['/work/x.fab', source]))
  refuse(first, { text: source })
  assert.equal(readFileSync(marker, 'utf8'), '')
})

test('only a regular file can be an interrupted script write', t => {
  const { dir, refuse } = job(t)
  const pending = join(dir, '.script.next')
  mkdirSync(pending)
  refuse(first)
  rmSync(pending, { recursive: true })
  symlinkSync('missing', pending)
  refuse(first)
  assert.deepEqual(readdirSync(dir), ['.script.next'])
})

for (const [cut, bytes] of [['after creation', 0], ['mid-write', 10], ['before rename', undefined]]) {
  test(`first open interrupted ${cut} can retry the original item`, async t => {
    const { dir, open, calls } = job(t)
    const failure = new Error('interrupted script save')
    const pending = join(dir, '.script.next')
    let unexpected
    if (bytes === undefined) {
      t.mock.method(fs, 'renameSync', () => { throw failure })
    } else {
      const write = fs.writeFileSync
      t.mock.method(fs, 'writeFileSync', (file, data, options) => {
        write(file, data.slice(0, bytes), options)
        throw failure
      })
    }
    syncBuiltinESMExports()
    try {
      assert.throws(() => unexpected = open(first), error => error === failure)
    } finally {
      t.mock.restoreAll()
      syncBuiltinESMExports()
      await unexpected
    }
    assert.deepEqual(calls, [])
    assert.deepEqual(readdirSync(dir), ['.script.next'])
    const length = readFileSync(pending).length
    if (bytes === undefined) assert.ok(length > 0)
    else assert.equal(length, bytes)
    const saved = await open(first)
    assert.deepEqual(saved.statuses, ['done'])
    assert.deepEqual(await open(), saved)
  })
}
