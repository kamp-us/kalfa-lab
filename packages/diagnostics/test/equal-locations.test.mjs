import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Schema } from 'effect'
import * as D from '@kalfa/diagnostics/Diagnostic'
import * as S from '@kalfa/diagnostics/Diagnostics'
import * as T from '@kalfa/diagnostics/TestDiagnostics'
import { handle, relatedRows } from './command.ts'

const unhandled = D.make('fabsh/unhandled-error', {
  explain: 'A handler is missing.',
  relatedLocations: Schema.Struct({ sources: Schema.NonEmptyArray(D.RelatedLocation) }),
})
const location = { _tag: 'repo', path: 'overnight.fab', line: 6 }
const fields = { location, message: 'Unhandled NeedsDecision.', hint: 'Add a handler.' }
const call = (line, message) => ({ location: { ...location, line }, message })

for (const receiver of ['service', 'collector']) {
  test(`${receiver}: neither a message nor a line identifies a related call`, () => {
    const received = []
    const service = { report: row => Effect.sync(() => { received.push(row) }) }
    const read = receiver === 'service' ? Effect.sync(() => received.slice()) : T.reported
    const history = Effect.gen(function* () {
      const send = (...sources) => handle({ diagnostic: D.carry(unhandled, { ...fields, relatedLocations: { sources } }) })
      yield* send(call(7, 'May refuse.'), call(8, 'May refuse.'))
      const before = (yield* read).flatMap(relatedRows)
      // Two calls can share a line when the author writes the chain on one line.
      yield* send(call(7, 'Repair may refuse.'), call(7, 'Verify may refuse.'))
      return [before, (yield* read).flatMap(relatedRows)]
    })
    const actual = Effect.runSync(receiver === 'service'
      ? Effect.provideService(history, S.Diagnostics, service)
      : Effect.provide(history, T.layer))
    const first = [
      { role: 'sources', at: 'overnight.fab:7', message: 'May refuse.' },
      { role: 'sources', at: 'overnight.fab:8', message: 'May refuse.' },
    ]
    assert.deepEqual(actual, [first, [...first,
      { role: 'sources', at: 'overnight.fab:7', message: 'Repair may refuse.' },
      { role: 'sources', at: 'overnight.fab:7', message: 'Verify may refuse.' },
    ]])
  })
}
