import { Effect, Option, Schema } from 'effect'
import * as D from '@kalfa/diagnostics/Diagnostic'
import * as S from '@kalfa/diagnostics/Diagnostics'
import * as T from '@kalfa/diagnostics/TestDiagnostics'

const explain = 'Missing data.'
const plain = D.make('a/plain', { explain })
const relatedLocations = Schema.Struct({ origin: D.RelatedLocation, sources: Schema.NonEmptyArray(D.RelatedLocation) })
export const mixed = D.make('a/mixed', { explain, relatedLocations })
const item = { location: { _tag: 'repo', path: 'file' }, message: 'Here' } as const
const text = { ...item, hint: 'Recheck.' }
const fields = { ...text, severity: 'warning' } as const
const roles = { origin: item, sources: [item, item] } as const
const c = D.carry(mixed, { ...text, relatedLocations: roles })
const loc: D.Location = c.fields.relatedLocations.origin.location
const head: D.RelatedLocation = c.fields.relatedLocations.sources[0]
const exact: typeof mixed = c.declared
const forwarded: D.Carried = c
const generic: S.Fields = forwarded.fields
const report: Effect.Effect<void, never, S.Diagnostics> = S.report(c.declared, c.fields)
S.report(mixed, { ...fields, relatedLocations: { origin: item, sources: [item] } })
const found: Option.Option<D.Carried> = D.fromError({ diagnostic: c })
if (Option.isSome(found)) S.report(found.value.declared, found.value.fields)
type Role = D.RelatedLocation | readonly [D.RelatedLocation, ...D.RelatedLocation[]]
const show = (record: D.Reported | S.Fields | D.Carried['fields']) => {
  const map: Readonly<Record<string, Role>> | undefined = record.relatedLocations
  return Object.entries(map ?? {}).map(([name, value]) => [name, D.formatLocation(('location' in value ? value : value[0]).location)])
}
Effect.gen(function* () {
  const receiver = yield* S.Diagnostics
  for (const row of yield* T.reported) {
    show(row)
    // @ts-expect-error public records are not checked service input
    receiver.report(row)
  }
}).pipe(Effect.provide(T.layer))
// @ts-expect-error a carried item has no other role
c.fields.relatedLocations.destination
// @ts-expect-error no undeclared relationships
D.carry(plain, { ...text, relatedLocations: {} })
// @ts-expect-error no undeclared relationships
S.report(plain, { ...fields, relatedLocations: roles })
// @ts-expect-error required relationships
D.carry(mixed, text)
// @ts-expect-error required relationships survive carry
S.report(c.declared, fields)
// @ts-expect-error missing origin
D.carry(mixed, { ...text, relatedLocations: { sources: [item] } })
// @ts-expect-error missing sources
S.report(mixed, { ...fields, relatedLocations: { origin: item } })
// @ts-expect-error extra role
D.carry(mixed, { ...text, relatedLocations: { ...roles, extra: item } })
// @ts-expect-error extra role
S.report(mixed, { ...fields, relatedLocations: { ...roles, extra: item } })
// @ts-expect-error lists must be nonempty
D.carry(mixed, { ...text, relatedLocations: { origin: item, sources: [] } })
// @ts-expect-error lists must be nonempty
S.report(mixed, { ...fields, relatedLocations: { origin: item, sources: [] } })
// @ts-expect-error origin is not a list
S.report(mixed, { ...fields, relatedLocations: { ...roles, origin: [item] } })
// @ts-expect-error later items need messages too
D.carry(mixed, { ...text, relatedLocations: { origin: item, sources: [item, { location: loc }] } })
// @ts-expect-error no optional role
D.make('a/b', { explain, relatedLocations: Schema.Struct({ a: Schema.optionalKey(D.RelatedLocation) }) })
// @ts-expect-error no possibly empty array
D.make('a/b', { explain, relatedLocations: Schema.Struct({ a: Schema.Array(D.RelatedLocation) }) })
// @ts-expect-error no nested roles
D.make('a/b', { explain, relatedLocations: Schema.Struct({ a: relatedLocations }) })
// @ts-expect-error no empty declaration
D.make('a/b', { explain, relatedLocations: Schema.Struct({}) })
// @ts-expect-error whitespace is not a role name
D.make('a/b', { explain, relatedLocations: Schema.Struct({ ' \t': D.RelatedLocation }) })
// @ts-expect-error raw structural lookalikes do not check nonblank messages
D.make('a/b', { explain, relatedLocations: Schema.Struct({ a: Schema.Struct({ location: D.Location, message: Schema.String }) }) })
// @ts-expect-error a list must not be supplied as a singleton
D.carry(mixed, { ...text, relatedLocations: { ...roles, sources: item } })
// @ts-expect-error later locations must be valid
S.report(mixed, { ...fields, relatedLocations: { origin: item, sources: [item, { ...item, location: { _tag: 'flag', name: '-f', line: 1 } }] } })
// @ts-expect-error a missing declaration cannot be replaced with an empty dictionary
S.report(plain, { ...fields, relatedLocations: {} })
const opaque = (declared: D.Declared, fields: S.Fields) => S.report(declared, fields)
const copied: S.Fields = { ...fields, relatedLocations: { arbitrary: item, list: [item] } }
opaque(mixed, copied)
