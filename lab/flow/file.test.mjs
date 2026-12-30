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
  const prefix = `from . use feedback, repair, checks
    feedback as pr
    repair as repair
    checks as verifier
    on @pr#commented ( -> @repair:propose -> @verifier:verify`
  let opened = 0
  const observeOpen = (_, journal) => { opened++; return journal }
  for (const [body, problem] of [
    [`${prefix} )`, /error handler/],
    [`${prefix} on WrongTag -> @pr:flag )`, /WrongTag/],
  ]) {
    writeFileSync(file, body)
    assert.throws(() => start(store, undefined, {}, observeOpen), error =>
      Error.isError(error) && Object.getPrototypeOf(error) === Error.prototype && problem.test(error.message))
    assert.equal(opened, 0)
    assert.equal(existsSync(store), false)
  }
  writeFileSync(file, source)
  const result = await start(store, undefined, {}, observeOpen)
  assert.deepEqual(result.statuses, [])
  assert.equal(opened, 3)
})

test('editing just the starts in the actual file changes which notebooks open', async t => {
  const { start, store, file, Checks } = await submission(t)
  const source = readFileSync(file, 'utf8')
  let starts = 0
  const implement = Checks.implement
  t.mock.method(Checks, 'implement', setup => implement(context => {
    starts++
    return setup(context)
  }))
  const declaration = /^[ \t]*checks[ \t]+as[ \t]+verifier[ \t]*\r?$/m
  const extra = source.replace(declaration, 'checks as verifier\nchecks as backup')
  const normal = ['pr', 'repair', 'verifier']
  // The import and the call survive. A host that starts a default Checks would hide the mistake.
  writeFileSync(file, source.replace(declaration, ''))
  const attempts = []
  assert.throws(() => start(store, undefined, {}, (alias, journal) => {
    attempts.push(alias)
    return journal
  }), /Missing Program verifier/)
  assert.deepEqual(attempts, [])
  assert.equal(starts, 0)
  assert.equal(existsSync(store), false)
  for (const [index, text] of [source, extra, source].entries()) {
    writeFileSync(file, text)
    const opened = []
    await start(join(store, String(index)), undefined, {}, (alias, journal) => {
      opened.push(alias)
      return journal
    })
    assert.deepEqual(opened.sort(), index === 1 ? ['backup', ...normal] : normal)
    assert.equal(starts, index === 1 ? 2 : 1)
    starts = 0
  }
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
  const edited = source.replaceAll('@verifier:verify', '@verifier:audit')
  assert.notEqual(edited, source)
  for (const [index, operation] of ['verify', 'audit', 'verify'].entries()) {
    writeFileSync(file, operation === 'audit' ? edited : source)
    const sent = []
    const result = await start(join(store, String(index)), comment, {
      prepare: () => Effect.succeed(patch),
      inspect: () => Effect.succeed(finding),
      observe: (kind, request) => sent.push([kind, ...request.target]),
    })
    assert.deepEqual(sent, [['send', 'repair', 'propose'], ['send', 'verifier', operation]])
    assert.deepEqual(entered.splice(0), [[operation, { comment, patch }]])
    assert.deepEqual(result.statuses, ['done'])
    assert.deepEqual(result.findings, [{ comment, ...finding }])
  }
})
