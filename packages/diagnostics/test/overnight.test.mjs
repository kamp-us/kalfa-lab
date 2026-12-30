import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Schema } from 'effect'
import { handle, relatedRows } from './command.ts'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import * as Diagnostics from '@kalfa/diagnostics/Diagnostics'
import * as TestDiagnostics from '@kalfa/diagnostics/TestDiagnostics'

// Caller example, not compiler output. The command doesn't know the error classes.
const missing = Diagnostic.make('fabsh/unknown-name', { explain: 'The script never named this value.' })
const unavailable = Diagnostic.make('fabsh/unavailable-value', {
  explain: 'A refused call has no success value.',
  relatedLocations: Schema.Struct({
    declaration: Diagnostic.RelatedLocation,
    errorHandler: Diagnostic.RelatedLocation,
  }),
})
const use = { _tag: 'repo', path: 'overnight.fab', line: 11 }

class UnknownName extends Schema.TaggedError()('UnknownName', { name: Schema.String }) {
  get diagnostic() {
    return Diagnostic.carry(missing, {
      message: `Unknown name ${this.name}`, location: use, hint: 'Check the name against the script.',
    })
  }
}
class UnavailableValue extends Schema.TaggedError()('UnavailableValue', { name: Schema.String }) {
  get diagnostic() {
    return Diagnostic.carry(unavailable, {
      message: `Unknown name ${this.name}`, location: use, hint: 'Use .reason from the refusal.',
      relatedLocations: {
        declaration: { location: { ...use, line: 8 }, message: 'Named on success.' },
        errorHandler: { location: { ...use, line: 10 }, message: 'Repair refused.' },
      },
    })
  }
}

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
  const unhandled = Diagnostic.make('fabsh/unhandled-error', {
    explain: 'Every declared error needs a handler in an event chain.',
    relatedLocations: Schema.Struct({ sources: Schema.NonEmptyArray(Diagnostic.RelatedLocation) }),
  })
  const rows = Effect.gen(function* () {
    yield* Diagnostics.report(unhandled, {
      severity: 'error', message: 'NeedsDecision has no handler.', hint: 'Add a handler.',
      location: { ...use, line: 6 },
      relatedLocations: { sources: [
        { location: { ...use, line: 7 }, message: 'Repair may refuse.' },
        { location: { ...use, line: 8 }, message: 'Verify may refuse.' },
      ] },
    })
    return (yield* TestDiagnostics.reported).flatMap(relatedRows)
  })
  assert.deepEqual(Effect.runSync(Effect.provide(rows, TestDiagnostics.layer)), [
    { role: 'sources', at: 'overnight.fab:7', message: 'Repair may refuse.' },
    { role: 'sources', at: 'overnight.fab:8', message: 'Verify may refuse.' },
  ])
})
