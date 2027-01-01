// Run with `node lab/flow/fom/chains/demo/check.mjs` from the checkout.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const script = readFileSync(new URL('mix.fab', import.meta.url), 'utf8')
const root = mkdtempSync(join(tmpdir(), 'fabsh-play-'))
try {
  const file = join(root, 'test.fab')
  const play = (source, input = '') => {
    writeFileSync(file, source)
    return spawnSync('./play', [file, ...(input ? [] : ['--once'])], { input, encoding: 'utf8', timeout: 60000 })
  }
  const mixed = play(script, 'archive 7\nsave Check bar 35 instead\nexport\nexport sunrise.wav\nquit\n')
  assert.equal(mixed.status, 0, mixed.stderr)
  const reports = mixed.stdout.split('@report:review   received ').slice(1)
  assert.equal(reports.length, 3)
  assert.match(reports[0], /notes \[7, 8, 9\]/)
  assert.doesNotMatch(reports[0], /Bring the strings back/)
  assert.match(reports[1], /notes \[8, 9, 10\]/)
  assert.match(reports[1], /Check bar 35 instead/)
  assert.doesNotMatch(reports[1], /bar 33/)
  assert.match(reports[2], /Bring the strings back/)
  const all = play(script.replace(':review', ':all'))
  assert.equal(all.status, 0, all.stderr)
  assert.match(all.stdout, /Bring the strings back/)
  const bad = play(script.replace('@book.active', '@book.missing'))
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /Missing output @book.missing/)
  assert.doesNotMatch(bad.stdout, /received export/)
  console.log('Verified three exports, an edited destination and a rejected output.')
} finally { rmSync(root, { recursive: true, force: true }) }
