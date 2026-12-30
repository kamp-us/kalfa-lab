import test from 'node:test'
import assert from 'node:assert/strict'
import { Cause, Effect, Exit, Option, Schema } from 'effect'
import * as D from '@kalfa/diagnostics/Diagnostic'
import * as S from '@kalfa/diagnostics/Diagnostics'
import * as T from '@kalfa/diagnostics/TestDiagnostics'

const explain = 'A value could not be read.'
const one = D.RelatedLocation
const many = Schema.NonEmptyArray(one)
const define = (code, roles) => [D.make(code, { explain, relatedLocations: Schema.Struct(roles) }), code]
const pair = define('fabsh/unavailable-value', { declaration: one, errorHandler: one })
const mixed = define('fabsh/import-conflict', { importer: one, candidates: many })
const list = define('fabsh/unhandled-error', { sources: many })
const plain = [D.make('fabsh/unknown-name', { explain }), 'fabsh/unknown-name']
const location = { _tag: 'repo', path: 'overnight.fab', line: 11, column: 4 }
const base = { location, message: 'Value unavailable', hint: 'Use another value.' }
const first = { location: { ...location, line: 2 }, message: 'Named here' }
const last = { location: { ...location, line: 9 }, message: 'Caught here' }
const original = { declaration: first, errorHandler: last }
const reversed = { errorHandler: { ...last, location: first.location }, declaration: { ...first, location: last.location } }
const env = { location: { _tag: 'environment', name: 'PORT' }, message: 'Configured here' }
const home = { location: { _tag: 'home', path: '~/a.fab', line: 6 }, message: 'Imported here' }
const flag = { location: { _tag: 'flag', name: '--port' }, message: 'Set here' }
const invalid = { ...last, location: { ...location, line: 0 } }
const blank = { ...last, message: ' \t\n' }
const imports = (...candidates) => ({ importer: home, candidates })

test('named and repeated locations can be displayed without knowing the code', () => {
  const report = { code: mixed[1], ...base, severity: 'warning', relatedLocations: imports(env, flag, first) }
  const decoded = Schema.decodeUnknownOption(D.Reported)(report)
  assert.ok(Option.isSome(decoded))
  assert.deepEqual(decoded.value, report)
  const display = Object.fromEntries(Object.entries(decoded.value.relatedLocations).map(([name, value]) =>
    [name, [value].flat().map(item => `${D.formatLocation(item.location)}: ${item.message}`)]))
  assert.deepEqual(display, { importer: ['~/a.fab:6: Imported here'], candidates: [
    'environment variable PORT: Configured here', 'flag --port: Set here', 'overnight.fab:2:4: Named here'] })
  const misplaced = { ...flag, location: { ...flag.location, line: 3 } }
  for (const roles of [imports(), imports(env, blank), imports(env, invalid), imports(env, misplaced)])
    assert.equal(Schema.is(D.Reported)({ ...report, relatedLocations: roles }), false)
})

test('the declaration rejects unsupported role shapes', () => {
  const badNames = [Schema.Struct({}), Schema.Struct({ '  ': one }), Schema.Struct({ [Symbol()]: one })]
  for (const relatedLocations of [many, ...badNames, ...[Schema.String, Schema.Array(one), Schema.optional(one),
    Schema.Struct({ nested: one }), Schema.NonEmptyArray(many)].map(bad => Schema.Struct({ good: one, bad }))])
    assert.throws(() => D.make('fabsh/unsupported-role', { explain, relatedLocations }))
})

test('only a branded diagnostic property can enter the command', () => {
  const fields = { ...base, relatedLocations: original }
  const carried = D.carry(pair[0], fields)
  for (const error of [carried, { diagnostic: { declared: pair[0], fields: { ...fields, severity: 'error' } } }, null])
    assert.ok(Option.isNone(D.fromError(error)))
})

function scenario(read, extraChecks) {
  return Effect.gen(function* () {
    const accepted = [], history = []
    assert.deepEqual(yield* read, [])
    function* attempt([declared, code], roles, valid = true, direct = false) {
      const fields = structuredClone(roles === undefined ? base : { ...base, relatedLocations: roles })
      const expected = { ...structuredClone(fields), severity: direct ? 'warning' : 'error' }
      let action
      if (direct) action = S.report(declared, { ...fields, severity: 'warning' })
      else {
        const carried = D.carry(declared, fields)
        assert.deepEqual(carried.fields, expected)
        const found = D.fromError({ diagnostic: carried })
        assert.ok(Option.isSome(found))
        assert.deepEqual(found.value.fields, expected)
        history.push([carried, expected], [found.value, expected])
        action = S.report(found.value.declared, found.value.fields)
      }
      const exit = yield* Effect.exit(action)
      if (valid) {
        assert.ok(Exit.isSuccess(exit), `rejected ${JSON.stringify(expected)}`)
        accepted.push({ code, ...expected })
      } else {
        assert.ok(Exit.isFailure(exit) && Cause.hasDies(exit.cause), `not a defect: ${JSON.stringify(expected)}`)
      }
      assert.deepEqual(yield* read, accepted)
      for (const [carried, snapshot] of history) assert.deepEqual(carried.fields, snapshot)
    }
    // 15 attempts on each backend, then 6 extra rejections on the service only.
    yield* attempt(pair, original)
    yield* attempt(pair, reversed)
    yield* attempt(pair, { ...original, fallback: home }, false)
    yield* attempt(pair, original)
    yield* attempt(pair, reversed, true, true)
    yield* attempt(mixed, imports(env, flag, first))
    yield* attempt(mixed, imports(env, flag, { ...first, location: last.location }))
    yield* attempt(mixed, imports(env, flag, invalid), false)
    yield* attempt(mixed, imports(env, { ...first, location: last.location }, flag))
    yield* attempt(list, { sources: [first, last] }, true, true)
    yield* attempt(list, { sources: [first, blank] }, false, true)
    yield* attempt(list, { sources: [last, first] })
    yield* attempt(plain, undefined)
    yield* attempt(plain, {}, false, true)
    yield* attempt(plain, undefined, true, true)
    if (extraChecks) {
      for (const roles of [undefined, { declaration: first }, { ...original, declaration: blank }, { ...original, errorHandler: [last] }])
        yield* attempt(pair, roles, false, true)
      yield* attempt(mixed, { importer: home, candidates: first }, false, true)
      yield* attempt(list, { sources: [] }, false, true)
    }
  })
}

test('service receives only valid reports, in full, including after defects', () => {
  const seen = []
  const service = { report(d) { seen.push(structuredClone(d)); return Effect.void } }
  const program = Effect.provideService(scenario(Effect.sync(() => seen), true), S.Diagnostics, service)
  assert.doesNotThrow(() => Effect.runSync(program))
})

test('collector retains earlier reports, recovers after defects and starts empty on a new build', () => {
  assert.doesNotThrow(() => Effect.runSync(Effect.provide(scenario(T.reported, false), T.layer)))
  assert.deepEqual(Effect.runSync(Effect.provide(T.reported, T.layer)), [])
})
