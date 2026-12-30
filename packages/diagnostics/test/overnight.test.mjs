import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Option, Schema } from 'effect'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import * as Diagnostics from '@kalfa/diagnostics/Diagnostics'
import * as TestDiagnostics from '@kalfa/diagnostics/TestDiagnostics'

// Caller example, not compiler output. The command doesn't know the error classes.
const missing = Diagnostic.make('fabsh/unknown-name', { explain: 'The script never named this value.' })
const unavailable = Diagnostic.make('fabsh/unavailable-value', { explain: 'A refused call has no success value.' })
const use = { _tag: 'repo', path: 'overnight.fab', line: 11 }

class UnknownName extends Schema.TaggedError()('UnknownName', { name: Schema.String }) {
  get diagnostic() {
    return Diagnostic.carry(missing, {
      message: `Unknown name ${this.name}`, place: use, hint: 'Check the name against the script.',
    })
  }
}
class UnavailableValue extends Schema.TaggedError()('UnavailableValue', { name: Schema.String }) {
  get diagnostic() {
    return Diagnostic.carry(unavailable, {
      message: `Unknown name ${this.name}`, place: use, hint: 'Use .reason from the refusal.',
    })
  }
}

const handle = failure => Option.match(Diagnostic.fromError(failure), {
  onNone: () => Effect.fail(failure),
  onSome: ({ declared, fields }) => Diagnostics.report(declared, fields),
})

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
    assert.deepEqual(report.place, use)
    assert.equal(report.message, 'Unknown name $proposal')
  }
})
