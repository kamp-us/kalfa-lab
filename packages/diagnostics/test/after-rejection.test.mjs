import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Exit } from 'effect'
import * as D from '@kalfa/diagnostics/Diagnostic'
import * as S from '@kalfa/diagnostics/Diagnostics'
import * as T from '@kalfa/diagnostics/TestDiagnostics'

const first = D.make('fabsh/unknown-name', { explain: 'No declaration.' })
const next = D.make('fabsh/unavailable-value', { explain: 'No successful reply.' })
const fields = { severity: 'error', message: 'Unknown name $proposal', hint: 'Check the source.',
  location: { _tag: 'repo', path: 'overnight.fab', line: 11 } }

for (const target of ['service', 'collector']) {
  test(`${target}: a rejected report cannot swallow or relabel the next report`, () => {
    const delivered = []
    const service = { report: row => Effect.sync(() => { delivered.push(row) }) }
    const read = target === 'service' ? Effect.sync(() => delivered.slice()) : T.reported
    const record = Effect.gen(function* () {
      yield* S.report(first, fields)
      const before = yield* read
      const bad = yield* Effect.exit(S.report(first, { ...fields, hint: ' ' }))
      const after = yield* read
      yield* S.report(next, fields)
      return [before, Exit.hasDies(bad), after, yield* read]
    })
    const observed = Effect.runSync(target === 'service'
      ? Effect.provideService(record, S.Diagnostics, service)
      : Effect.provide(record, T.layer))
    const original = { code: 'fabsh/unknown-name', ...fields }
    const second = { code: 'fabsh/unavailable-value', ...fields }
    assert.deepEqual(observed, [[original], true, [original], [original, second]])
  })
}
