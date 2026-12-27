// Run from the checkout. This checks the full recording/replay path, not Program.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const runner = new URL('../run', import.meta.url)
test('replay never credits a different version for the same three Save calls', t => {
  const dir = mkdtempSync(join(tmpdir(), 'save-replay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'run.json')
  const run = mode => spawnSync('sh', ['lab/run', mode, file], {
    cwd: new URL('../', runner), encoding: 'utf8', timeout: 60000,
  })
  const fresh = run('--record')
  assert.equal(fresh.status, 0, fresh.stderr)
  const replay = run('--replay')
  assert.equal(replay.status, 0, replay.stderr)
  assert.equal(replay.stdout, fresh.stdout)
  const evidence = JSON.parse(readFileSync(file, 'utf8'))
  const a = 'examples/1/wrongReply', b = 'examples/1/foldCase'
  assert.ok(evidence[a] && evidence[b])
  ;[evidence[a], evidence[b]] = [evidence[b], evidence[a]]
  writeFileSync(file, JSON.stringify(evidence))
  const swapped = run('--replay')
  assert.equal(swapped.status, 1, swapped.stdout)
  for (const key of [a, b]) assert.ok(swapped.stderr.includes(`${key}: inconclusive`), swapped.stderr)

  // A different list is not necessarily missing the second note.
  ;[evidence[a], evidence[b]] = [evidence[b], evidence[a]]
  const group = 'regression/numericKeys'
  const both = evidence[`${group}/original`][1].row.active
  evidence[`${group}/numericKeys`][1].row.active = both.toReversed()
  writeFileSync(file, JSON.stringify(evidence))
  const reversed = run('--replay')
  assert.equal(reversed.status, 1, reversed.stdout)
  assert.match(reversed.stderr, /Did not detect a missing second note for numericKeys/)
})
