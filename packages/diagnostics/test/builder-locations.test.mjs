import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Exit, Option, Schema } from 'effect'
import * as D from '@kalfa/diagnostics/Diagnostic'
import * as S from '@kalfa/diagnostics/Diagnostics'
import * as T from '@kalfa/diagnostics/TestDiagnostics'

const explain = 'The value is unavailable.'
const primary = { _tag: 'repo', path: 'overnight.fab', line: 11, column: 2 }
const text = { location: primary, message: 'Value unavailable', hint: 'Use .reason.' }
const fields = { ...text, severity: 'error' }
const one = D.RelatedLocation, many = Schema.NonEmptyArray(one)
const declare = (name, roles) => D.make(`fabsh/${name}`, { explain, relatedLocations: Schema.Struct(roles) })
const plain = D.make('fabsh/unknown-name', { explain })
const pair = declare('unavailable-value', { declaration: one, errorHandler: one })
const list = declare('unhandled-error', { sources: many })
const mixed = declare('custom', { 'before-use': many, context: one })
const a = { location: { ...primary, line: 8 }, message: 'Named here' }
const b = { location: { ...primary, line: 10 }, message: 'Refused here' }
const flag = { location: { _tag: 'flag', name: '--port' }, message: 'Option' }
const home = { location: { _tag: 'home', path: '$CACHE/import' }, message: 'File' }
const env = { location: { _tag: 'environment', name: 'NAME' }, message: 'Variable' }
const original = { declaration: a, errorHandler: b }
const reverse = { declaration: b, errorHandler: a }
const swapped = { errorHandler: { ...b, location: a.location }, declaration: { ...a, location: b.location } }
const sources = { sources: [a, home, env] }, changed = { sources: [a, home, flag] }
const custom = { context: env, 'before-use': [b, a, b] }
const blank = { ...b, message: ' \t' }
const badFlag = { ...flag, location: { ...flag.location, line: 1 } }
const withRoles = (relatedLocations, severity = 'error') => ({ ...fields, severity, relatedLocations })
const row = (name, data) => ({ code: `fabsh/${name}`, ...data })
const carried = (declared, relatedLocations) => D.carry(declared, { ...text, relatedLocations })

test('carried relationships survive an opaque reader, including invalid unchecked data', () => {
  for (const [declared, roles] of [[pair, original], [pair, reverse], [list, sources], [list, changed],
    [mixed, custom], [pair, { declaration: a }], [list, { sources: [a, blank] }]]) {
    const expected = structuredClone(withRoles(roles))
    const diagnostic = carried(declared, roles)
    assert.deepEqual(diagnostic.fields, expected)
    const found = D.fromError({ get diagnostic() { return diagnostic } })
    assert.ok(Option.isSome(found))
    assert.deepEqual(found.value.fields, expected)
    assert.equal(found.value.declared.code, declared.code)
    assert.ok(Option.isNone(D.fromError({ diagnostic: { declared, fields: expected } })))
  }
  assert.deepEqual(D.carry(plain, text).fields, fields)
})

const forward = diagnostic => Option.match(D.fromError({ diagnostic }), {
  onSome: c => S.report(c.declared, c.fields), onNone: () => Effect.fail('missing diagnostic')
})
for (const target of ['service', 'collector']) {
  test(`${target}: keep role assignments and list order across a rejected report`, () => {
    const deliveries = []
    const service = { report(d) { deliveries.push(d); return Effect.void } }
    const read = target === 'service' ? Effect.sync(() => deliveries.slice()) : T.reported
    const attempts = [
      [() => forward(carried(pair, original)), row('unavailable-value', withRoles(original))],
      [() => forward(carried(pair, reverse)), row('unavailable-value', withRoles(reverse))],
      [() => forward(carried(pair, { declaration: a }))],
      [() => S.report(pair, withRoles(swapped, 'warning')), row('unavailable-value', withRoles(swapped, 'warning'))],
      [() => forward(carried(list, sources)), row('unhandled-error', withRoles(sources))],
      [() => S.report(list, withRoles({ sources: [a, home, badFlag] }))],
      [() => forward(carried(list, changed)), row('unhandled-error', withRoles(changed))],
      [() => forward(carried(mixed, custom)), row('custom', withRoles(custom))],
      [() => S.report(plain, withRoles({}))],
      [() => S.report(plain, fields), row('unknown-name', fields)]
    ]
    const rows = []
    const expected = attempts.map(([, value]) => {
      if (value) rows.push(value)
      return [value ? 'ok' : 'defect', structuredClone(rows)]
    })
    const run = Effect.gen(function* () {
      const seen = []
      for (const [attempt] of attempts) {
        const exit = yield* Effect.exit(Effect.suspend(attempt))
        seen.push([Exit.isSuccess(exit) ? 'ok' : Exit.hasDies(exit) ? 'defect' : 'failure', yield* read])
      }
      return seen
    })
    const actual = Effect.runSync(target === 'service' ? Effect.provideService(run, S.Diagnostics, service) : Effect.provide(run, T.layer))
    assert.deepEqual(actual, expected)
    if (target === 'collector') assert.deepEqual(Effect.runSync(Effect.provide(T.reported, T.layer)), [])
  })
}

test('malformed reports die before invoking the service', () => {
  const seen = []
  const service = { report(d) { seen.push(d); return Effect.void } }
  const bad = [[plain, withRoles(original)], [pair, fields], [pair, withRoles({ errorHandler: b })],
    [pair, withRoles({ ...original, typo: a })], [pair, withRoles({ ...original, declaration: [a] })],
    [pair, withRoles({ ...original, errorHandler: blank })], [pair, withRoles({ ...original, declaration: badFlag })],
    [list, fields], [list, withRoles({ sources: [] })], [list, withRoles({ sources: a })],
    [list, withRoles({ sources: [a, blank] })], [list, withRoles({ sources: [a, { location: primary }] })],
    [list, withRoles({ sources: [a, { ...a, location: { ...primary, line: 0 } }] })],
    [mixed, withRoles({ ...custom, context: [a] })], [mixed, withRoles({ ...custom, 'before-use': [] })],
    [mixed, withRoles({ ...custom, more: [a] })]]
  for (const [declared, input] of bad) {
    let report
    assert.doesNotThrow(() => { report = S.report(declared, input) })
    const exit = Effect.runSyncExit(Effect.provideService(report, S.Diagnostics, service))
    assert.equal(Exit.hasDies(exit), true, JSON.stringify(input))
    assert.deepEqual(seen, [])
  }
})

test('unsupported declarations fail at make', () => {
  for (const schema of [one, many, { anchor: one }, Schema.String, Schema.Struct({}), Schema.Struct({ ' ': one }),
    Schema.Struct({ a: Schema.Struct({ location: D.Location, message: Schema.String }) }),
    Schema.Struct({ a: Schema.optionalKey(one) }), Schema.Struct({ a: Schema.Array(one) }),
    Schema.Struct({ a: one, b: Schema.Struct({ nested: one }) }), Schema.Struct({ a: Schema.NonEmptyArray(D.Location) })])
    assert.throws(() => D.make('fabsh/bad', { explain, relatedLocations: schema }))
})

test('a generic report schema preserves all names and rejects invalid list tails', () => {
  const record = row('custom', withRoles(custom))
  assert.deepEqual(Schema.decodeUnknownSync(D.Reported)(record), record)
  for (const roles of [{ x: [] }, { x: blank }, { x: [a, blank] }, { x: [a, badFlag] }])
    assert.equal(Schema.is(D.Reported)({ ...record, relatedLocations: roles }), false)
  assert.equal(Schema.is(one)(blank), false)
  assert.deepEqual([a, flag, home, env].map(r => D.formatLocation(r.location)),
    ['overnight.fab:8:2', 'flag --port', '$CACHE/import', 'environment variable NAME'])
})
