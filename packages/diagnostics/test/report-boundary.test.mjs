import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Exit, Schema } from 'effect'
import * as D from '@kalfa/diagnostics/Diagnostic'
import * as S from '@kalfa/diagnostics/Diagnostics'
import * as T from '@kalfa/diagnostics/TestDiagnostics'
import { handle } from './command.ts'

const explain = 'An event chain must handle declared errors.'
const declared = D.make('fabsh/unhandled-error', {
  explain, relatedLocations: Schema.Struct({ sources: Schema.NonEmptyArray(D.RelatedLocation) }),
})
const weaker = Schema.Struct({ sources: Schema.Array(D.RelatedLocation) })
const location = { _tag: 'repo', path: 'overnight.fab', line: 6 }
const fields = { location, message: 'Unhandled NeedsDecision.', hint: 'Add a handler.' }
const source = { location: { ...location, line: 7 }, message: 'May refuse.' }
const carry = (code, sources) => D.carry(code, { ...fields, relatedLocations: { sources } })

for (const target of ['service', 'collector']) {
  const run = program => {
    const seen = []
    const service = { report: row => Effect.sync(() => { seen.push(row) }) }
    return Effect.runSync(target === 'service'
      ? Effect.provideService(program(Effect.sync(() => seen.slice())), S.Diagnostics, service)
      : Effect.provide(program(T.reported), T.layer))
  }
  test(`${target}: a JavaScript lookalike cannot supply a weaker schema`, () => {
    assert.throws(() => D.make(declared.code, { explain, relatedLocations: weaker }))
    for (const fake of [
      { code: declared.code, explain, relatedLocations: weaker },
      { ...declared, relatedLocations: weaker },
    ]) {
      const [died, delivered] = run(read => Effect.gen(function* () {
        const bad = yield* Effect.exit(handle({ diagnostic: carry(fake, []) }))
        return [Exit.hasDies(bad), yield* read]
      }))
      assert.deepEqual(delivered, [])
      assert.equal(died, true)
    }
  })
  test(`${target}: a single source remains a list after a rejected empty list`, () => {
    const last = carry(declared, [source])
    assert.deepEqual(last.fields.relatedLocations, { sources: [source] })
    const observed = run(read => Effect.gen(function* () {
      yield* handle({ diagnostic: carry(declared, [source, source]) })
      const bad = yield* Effect.exit(handle({ diagnostic: carry(declared, []) }))
      const before = yield* read
      yield* handle({ diagnostic: last })
      const sources = rows => rows.map(row => row.relatedLocations.sources)
      return [Exit.hasDies(bad), sources(before), sources(yield* read)]
    }))
    assert.deepEqual(observed, [true, [[source, source]], [[source, source], [source]]])
  })
}
