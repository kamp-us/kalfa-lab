// A local recording, not a patch runner for arbitrary GitHub comments.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { Effect } from 'effect'
import { NeedsDecision } from './overnight.ts'

const fixture = name => join(import.meta.dirname, 'replay', name)
export const comment = JSON.parse(readFileSync(join(import.meta.dirname, 'comment.json'), 'utf8'))
export const patch = readFileSync(fixture('repair.patch'), 'utf8')
export const prepare = input => isDeepStrictEqual(input, comment)
  ? Effect.succeed(patch)
  : Effect.fail(new NeedsDecision({ comment: input, reason: 'No reviewed patch for this revision' }))

// Keep the same depth as lab/history for relative imports. Only test the frozen, trusted patch.
export function verify(proposal) {
  if (!isDeepStrictEqual(proposal, { comment, patch })) {
    return { verdict: 'blocked', evidence: 'Unexpected comment, revision or patch' }
  }
  const dir = mkdtempSync(join(import.meta.dirname, '..', 'review-'))
  try {
    const law = join(dir, 'Save.laws.ts')
    copyFileSync(fixture('Save.laws.fixture.ts'), law)
    for (const name of ['review.test.mjs', 'repair.test.mjs']) copyFileSync(fixture(name), join(dir, name))
    // This is a new test runner, not a child reporting to its parent's node:test process.
    const { NODE_TEST_CONTEXT, ...env } = process.env
    const run = () => spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'review.test.mjs', 'repair.test.mjs'], {
      cwd: dir, env, encoding: 'utf8', timeout: 15000,
    })
    const before = run()
    assert.equal(before.status, 1, before.stderr)
    assert.match(before.stdout, /^# tests 20$/m)
    for (const name of ['matchesRequest rejects an extra', 'matchesReceipt rejects an extra', 'announcedOnce rejects an extra']) {
      assert.ok(before.stdout.split('\n').some(line => line.startsWith('not ok ') && line.includes(name)), before.stdout)
    }
    const edit = spawnSync('patch', ['-s', law], { cwd: dir, input: proposal.patch, encoding: 'utf8', timeout: 5000 })
    assert.equal(edit.status, 0, edit.stderr || edit.stdout)
    const after = run()
    if (after.status !== 0 || !/^# pass 20$/m.test(after.stdout)) {
      return { verdict: 'blocked', evidence: after.stderr || after.stdout || 'No verification result' }
    }
    return { verdict: 'verified', evidence: 'Extra input, reply and event fields reproduced. All 20 repair and review cases now pass.' }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
