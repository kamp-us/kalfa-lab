import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Effect } from 'effect'
import { localPrograms, startScript } from './host.ts'

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'follow-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const services = name => ({
  prepare: () => Effect.succeed(`patch-${name}`),
  inspect: ({ patch }) => Effect.succeed({ verdict: 'verified', evidence: `${patch}/${name}` }),
  observe() {},
})
const host = services('host')
const item = id => ({ id, url: `https://example.org/${id}`, body: `fix ${id}`, revision: 'r1' })
const done = (comment, evidence) => ({
  statuses: ['done'], findings: [{ comment, verdict: 'verified', evidence }], flagged: [],
})

function scripts() {
  const a = localPrograms(services('a'))
  const b = localPrograms(services('b'))
  const room = { feed: a.feedback, ra: a.repair, rb: b.repair, ca: a.checks, cb: b.checks }
  const tree = { '/work': room, '/caller': {} }
  for (const repair of ['a', 'b']) {
    for (const check of ['a', 'b']) {
      room[`${repair}${check}.fab`] = `from . use feed, ra, rb, ca, cb
cb as review_b
ra as fix_a
feed as source
ca as review_a
rb as fix_b

on @source#commented (
  -> @fix_${repair}:propose
  -> @review_${check}:verify
  on NeedsDecision -> @source:flag
)`
    }
  }
  return pair => ({ tree, path: `/work/${pair}.fab`, from: '/caller' })
}

test('each step independently selects its native implementation among starts of the same role', async t => {
  const source = scripts()
  const comment = item('one')
  for (const pair of ['aa', 'ab', 'ba', 'bb']) {
    const result = await startScript(directory(t), comment, host, source(pair))
    assert.deepEqual(result, done(comment, `patch-${pair[0]}/${pair[1]}`), pair)
  }
})

test('jobs sharing a script, entries and aliases retain separate histories', async t => {
  const source = scripts()('ab')
  const first = directory(t), second = directory(t)
  const open = (dir, comment) => startScript(dir, comment, host, source)
  const one = item('one'), two = item('two')
  assert.deepEqual(await open(first, one), done(one, 'patch-a/b'))
  assert.deepEqual(await open(second, undefined), { statuses: [], findings: [], flagged: [] })
  assert.deepEqual(await open(second, two), done(two, 'patch-a/b'))
  assert.deepEqual(await open(first, undefined), done(one, 'patch-a/b'))
})
