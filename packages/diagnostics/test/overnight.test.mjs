import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect } from 'effect'
import { handle, relatedRows } from './command.ts'
import { UnknownName, UnavailableValue, unhandled, missingHandler, use } from './overnight.mjs'
import * as Diagnostics from '@kalfa/diagnostics/Diagnostics'
import * as TestDiagnostics from '@kalfa/diagnostics/TestDiagnostics'

test('the command reports a typed failure and leaves unrelated failures alone', async () => {
  const run = Effect.gen(function* () {
    for (const Failure of [UnknownName, UnavailableValue]) {
      yield* Effect.fail(new Failure({ name: '$proposal' })).pipe(Effect.catch(handle))
    }
    const unrelated = new Error('no diagnostic')
    const failure = yield* Effect.flip(Effect.fail(unrelated).pipe(Effect.catch(handle)))
    return { failure, unrelated, reports: yield* TestDiagnostics.reported }
  })
  const { failure, unrelated, reports } = await Effect.runPromise(Effect.provide(run, TestDiagnostics.layer))
  assert.equal(failure, unrelated)
  assert.deepEqual(reports.map(r => r.code), ['fabsh/unknown-name', 'fabsh/unavailable-value'])
  assert.deepEqual(reports.map(r => r.hint), ['Check the name against the script.', 'Use .reason from the refusal.'])
  for (const report of reports) {
    assert.deepEqual(report.location, use)
    assert.equal(report.message, 'Unknown name $proposal')
  }
  assert.deepEqual(relatedRows(reports[0]), [])
  assert.deepEqual(relatedRows(reports[1]).sort((a, b) => a.role.localeCompare(b.role)), [
    { role: 'declaration', at: 'overnight.fab:8', message: 'Named on success.' },
    { role: 'errorHandler', at: 'overnight.fab:10', message: 'Repair refused.' },
  ])
})

test('one role can point to both calls without the command knowing that role', () => {
  const rows = Effect.gen(function* () {
    yield* Diagnostics.report(unhandled, missingHandler(true))
    return (yield* TestDiagnostics.reported).flatMap(relatedRows)
  })
  assert.deepEqual(Effect.runSync(Effect.provide(rows, TestDiagnostics.layer)), [
    { role: 'sources', at: 'overnight.fab:7', message: 'Repair may refuse.' },
    { role: 'sources', at: 'overnight.fab:8', message: 'Verify may refuse.' },
  ])
})
