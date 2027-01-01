import assert from 'node:assert/strict'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'
import { connectNative } from '../../host.ts'
import { createRepository } from './git.mjs'
import { Checks } from './pull-request.mjs'
import { tools, toolEntries } from './tools.mjs'

// The answer belongs to the requested checkout and reflects the process exit.
const requested = ({ commit, run, reply }) =>
  commit === run.commit && commit === run.tested && commit === reply.commit
const truthful = ({ run, reply }) =>
  (run.exit === 0 && reply.verdict === 'passed') || (run.exit === 1 && reply.verdict === 'failed')
const all = (...checks) => call => checks.every(check => check(call))
const checkedPush = all(requested, truthful)

const checkout = tools.git.operations.checkout, test = tools.node.operations.test
assert.equal(checkout.input, Checks.operations.run.input)
assert.equal(test.input, checkout.success)
assert.equal(test.success, Checks.operations.run.success)

const dir = mkdtempSync(join(tmpdir(), 'ci-tools-'))
const exits = [], calls = [], runs = [], recordings = []
let children = 0
function childStarted({ process: child }) {
  children++
  child.once('exit', code => {
    if (child.spawnfile === process.execPath && child.spawnargs.includes('--test')) exits.push(code)
  })
}
const saved = { GIT_DIR: process.env.GIT_DIR, NODE_OPTIONS: process.env.NODE_OPTIONS }
subscribe('child_process', childStarted)
try {
  process.env.GIT_DIR = join(dir, 'wrong-repo')
  process.env.NODE_OPTIONS = '--require=./missing-preload.cjs'
  const repo = createRepository(dir), other = createRepository(dir)
  const entries = toolEntries(repo, call => calls.push(call), run => runs.push(run))
  const foreign = other.checkout(other.push({ key: 'C', author: 'agent', verdict: 'passed' }).sha)
  const A = repo.push({ key: 'A', author: 'human', verdict: 'passed' }).sha
  const B = repo.push({ key: 'B', author: 'agent', verdict: 'failed' }).sha
  assert.notEqual(A, B)
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const tree = yield* connectNative(dir, 'tree', entries.git)
    const runner = yield* connectNative(dir, 'runner', entries.node)
    // HEAD already points to B. Keep both snapshots live; test the older checkout first.
    const b = yield* tree.call('send', 'checkout-B', 'checkout', { commit: B })
    const a = yield* tree.call('send', 'checkout-A', 'checkout', { commit: A })
    assert.deepEqual(calls, [{ operation: 'checkout', commit: B }, { operation: 'checkout', commit: A }])
    assert.deepEqual(runs, [])
    assert.equal(a.commit, A)
    assert.equal(b.commit, B)
    assert.notEqual(a.directory, b.directory)
    assert.ok(existsSync(a.directory) && existsSync(b.directory))

    // Invalid receipts are fixture misuse, not a new domain failure of the Programs.
    yield* Effect.promise(async () => {
      const before = children
      assert.throws(() => repo.checkout('HEAD'), /not an example commit/)
      await assert.rejects(repo.test({ ...a, commit: B }), /not an issued snapshot/)
      await assert.rejects(repo.test({ ...a, directory: dir }), /not an issued snapshot/)
      await assert.rejects(repo.test({ ...a, directory: foreign.directory }), /not an issued snapshot/)
      await assert.rejects(other.test(a), /not an issued snapshot/)
      assert.equal(children, before)
      assert.ok(existsSync(foreign.directory))
    })

    for (const [snapshot, commit, exit, verdict, evidence] of [
      [b, B, 1, 'failed', 'check B failed: expected 375 cents, got 128'],
      [a, A, 0, 'passed', 'check A passed'],
    ]) {
      const reply = yield* runner.call('send', commit, 'test', snapshot)
      assert.deepEqual(calls.at(-1), { operation: 'test', commit })
      assert.deepEqual(runs.at(-1), { commit, tested: commit, exit })
      assert.deepEqual(reply, { commit, verdict, evidence })
      assert.equal(existsSync(snapshot.directory), false)
      const call = { commit, run: runs.at(-1), reply }
      assert.ok(checkedPush(call))
      recordings.push(JSON.stringify(call))
      yield* Effect.promise(() => assert.rejects(repo.test(snapshot), /not an issued snapshot/))
    }
  })))
  assert.equal(calls.length, 4)
  assert.equal(runs.length, 2)
  assert.deepEqual(exits, [1, 0])

  const changed = repo.checkout(A)
  writeFileSync(join(changed.directory, 'subtotal.test.mjs'), '')
  await assert.rejects(repo.test(changed), /git diff/)
  assert.deepEqual(exits, [1, 0])
} finally {
  unsubscribe('child_process', childStarted)
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  rmSync(dir, { recursive: true, force: true })
}

for (const recording of recordings) {
  const call = JSON.parse(recording)
  const other = JSON.parse(recordings.find(row => row !== recording))
  for (const stale of [false, true]) for (const flipped of [false, true]) {
    const sample = structuredClone(call)
    if (stale) sample.run.tested = other.commit
    if (flipped) sample.reply.verdict = other.reply.verdict
    assert.equal(all(requested)(sample), !stale)
    assert.equal(all(truthful)(sample), !flipped)
    assert.equal(checkedPush(sample), !stale && !flipped)
  }
}
console.log('Git and Node tested isolated snapshots; checked both live answers and detached recordings')
