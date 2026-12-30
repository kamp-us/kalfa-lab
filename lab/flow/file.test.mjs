import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { Effect } from 'effect'

// Exercise the same entry point as the restart replay, without changing its file.
async function submission(t) {
  const dir = mkdtempSync(join(import.meta.dirname, '../submission-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const file of ['host.ts', 'overnight.ts', 'flow.ts', 'compile.ts', 'overnight.fab']) {
    copyFileSync(join(import.meta.dirname, file), join(dir, file))
  }
  const { start } = await import(pathToFileURL(join(dir, 'host.ts')).href)
  const store = join(dir, 'journal')
  const file = join(dir, 'overnight.fab')
  const { Checks } = await import(pathToFileURL(join(dir, 'overnight.ts')).href)
  return { start, store, file, Checks }
}

test('a missing handler in the actual file stops the host before opening any Program', async t => {
  const { start, store, file } = await submission(t)
  const source = readFileSync(file, 'utf8')
  const prefix = 'on @pr#commented ( -> @repair:propose -> @checks:verify'
  let opened = 0
  const observeOpen = (_, journal) => { opened++; return journal }
  for (const [body, problem] of [
    [`${prefix} )`, /error handler/],
    [`${prefix} on WrongTag -> @pr:flag )`, /WrongTag/],
  ]) {
    writeFileSync(file, body)
    assert.throws(() => start(store, undefined, {}, undefined, observeOpen), problem)
    assert.equal(opened, 0)
    assert.equal(existsSync(store), false)
  }
  writeFileSync(file, source)
  const result = await start(store, undefined, {}, undefined, observeOpen)
  assert.deepEqual(result.statuses, [])
  assert.equal(opened, 3)
})

test('editing the file changes which Checks operation receives the proposal', async t => {
  const { start, store, file, Checks } = await submission(t)
  const entered = []
  // Only the disposable declaration gets a second entry to the same real verifier.
  Checks.operations.audit = Checks.operations.verify
  const implement = Checks.implement
  t.mock.method(Checks, 'implement', setup => implement(context => Effect.map(setup(context), handler => {
    const record = name => proposal => {
      entered.push([name, proposal])
      return handler.operations.verify(proposal)
    }
    return { ...handler, operations: { verify: record('verify'), audit: record('audit') } }
  })))

  const comment = { id: 'one', revision: 'A', body: 'extra fields', url: 'review' }
  const patch = 'compare whole values'
  const finding = { verdict: 'verified', evidence: 'checked' }
  const source = readFileSync(file, 'utf8')
  // The same reference can appear in a full-line comment before the call.
  const edited = source.replaceAll('@checks:verify', '@checks:audit')
  assert.notEqual(edited, source)
  for (const [index, operation] of ['verify', 'audit', 'verify'].entries()) {
    writeFileSync(file, operation === 'audit' ? edited : source)
    const sent = []
    const result = await start(join(store, String(index)), comment, {
      prepare: () => Effect.succeed(patch),
      inspect: () => Effect.succeed(finding),
      observe: (kind, request) => sent.push([kind, ...request.target]),
    })
    assert.deepEqual(sent, [['send', 'repair', 'propose'], ['send', 'checks', operation]])
    assert.deepEqual(entered.splice(0), [[operation, { comment, patch }]])
    assert.deepEqual(result.statuses, ['done'])
    assert.deepEqual(result.findings, [{ comment, ...finding }])
  }
})
