import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
// Don't inherit Git overrides (including GIT_DIR), user hooks or Node preload flags.
const env = { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim()
}

// The caller owns the disposable directory. Only our fixed example is executable.
export function createRepository(dir) {
  const root = mkdtempSync(join(resolve(dir), 'ci-'))
  const repo = join(root, 'source')
  git(root, 'init', '--template=', repo)
  const commits = new Set()

  function push({ key, author, verdict }) {
    assert(['A', 'B', 'C'].includes(key))
    assert(['human', 'agent'].includes(author))
    assert(['passed', 'failed'].includes(verdict))
    const operator = verdict === 'passed' ? '*' : '+'
    writeFileSync(join(repo, 'subtotal.mjs'), `export const subtotal = (cents, count) => cents ${operator} count\n`)
    writeFileSync(join(repo, 'subtotal.test.mjs'), `import assert from 'node:assert/strict'
import test from 'node:test'
import { subtotal } from './subtotal.mjs'

test('check ${key}', () => {
  assert.equal(subtotal(125, 3), 375, 'three items at 125 cents should cost 375 cents')
})
`)
    git(repo, 'add', 'subtotal.mjs', 'subtotal.test.mjs')
    git(repo, '-c', 'user.name=CI Example', '-c', 'user.email=ci@example.invalid', 'commit', '-m', `Check ${key}`)
    const sha = git(repo, 'rev-parse', 'HEAD')
    commits.add(sha)
    return { key, author, sha }
  }

  // A snapshot is a one-use receipt for a checkout made by this repository.
  // Never accept a caller's choice of working directory, even for a known SHA.
  const snapshots = new Map()
  function checkout(sha) {
    assert(commits.has(sha), 'not an example commit')
    const cwd = mkdtempSync(join(root, 'snapshot-'))
    try {
      git(root, 'clone', '--local', '--no-hardlinks', '--no-checkout', '--template=', repo, cwd)
      git(cwd, 'checkout', '--detach', sha)
      snapshots.set(cwd, sha)
      return { commit: sha, directory: cwd }
    } catch (error) {
      rmSync(cwd, { recursive: true, force: true })
      throw error
    }
  }

  async function test({ commit, directory: cwd }) {
    assert(snapshots.has(cwd) && snapshots.get(cwd) === commit, 'not an issued snapshot')
    snapshots.delete(cwd)
    try {
      const tested = git(cwd, 'rev-parse', 'HEAD')
      assert.equal(tested, commit, 'checkout changed')
      git(cwd, 'diff', '--quiet', 'HEAD', '--', 'subtotal.mjs', 'subtotal.test.mjs')
      const args = ['--test', '--test-reporter=tap', 'subtotal.test.mjs']
      let result
      try {
        result = await run(process.execPath, args, { cwd, env })
      } catch (error) {
        if (error.code !== 1) throw error
        result = error
      }
      const exit = result.code ?? 0
      const match = /^(not )?ok 1 - (check [ABC])$/m.exec(result.stdout)
      assert(match && Number(Boolean(match[1])) === exit, 'unexpected TAP result')
      if (!exit) return { tested, exit, evidence: `${match[2]} passed` }
      const expected = /^\s*expected: (\d+)$/m.exec(result.stdout)
      const actual = /^\s*actual: (\d+)$/m.exec(result.stdout)
      assert(expected && actual, 'missing subtotal assertion details')
      return { tested, exit, evidence: `${match[2]} failed: expected ${expected[1]} cents, got ${actual[1]}` }
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }

  async function check(sha) {
    return test(checkout(sha))
  }

  return { push, check, checkout, test }
}
