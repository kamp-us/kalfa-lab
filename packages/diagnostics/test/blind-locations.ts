import { Effect, Option, Schema } from 'effect'
import * as D from '@kalfa/diagnostics/Diagnostic'
import * as S from '@kalfa/diagnostics/Diagnostics'
import * as T from '@kalfa/diagnostics/TestDiagnostics'

const explain = 'A value could not be read.'
const one = D.RelatedLocation
const many = Schema.NonEmptyArray(one)
const relatedLocations = Schema.Struct({ declaration: one, errorHandler: one, alternatives: many })
const unavailable = D.make('fabsh/unavailable-value', { explain, relatedLocations })
const plain = D.make('fabsh/unknown-name', { explain })
const location: D.Location = { _tag: 'repo', path: 'overnight.fab', line: 11 }
const base = { location, message: 'Value unavailable', hint: 'Use another value.' }
const item: D.RelatedLocation = { location, message: 'Named here' }
const partial = { declaration: item, alternatives: [item] } as const
const roles = { ...partial, errorHandler: item }
const warning = { ...base, severity: 'warning' } as const
const carried = D.carry(unavailable, { ...base, relatedLocations: roles })
const severity: 'error' = carried.fields.severity
const handler: D.Location = carried.fields.relatedLocations.errorHandler.location
const first: D.RelatedLocation = carried.fields.relatedLocations.alternatives[0]
const direct: Effect.Effect<void, never, S.Diagnostics> = S.report(unavailable, { ...warning, relatedLocations: roles })
S.report(carried.declared, carried.fields)
S.report(plain, warning)
D.carry(plain, base)
// @ts-expect-error carried fields have no open role index
carried.fields.relatedLocations.fallback
// @ts-expect-error declaration is retained, including required roles
S.report(carried.declared, warning)
// @ts-expect-error missing relatedLocations
D.carry(unavailable, base)
// @ts-expect-error missing errorHandler
S.report(unavailable, { ...warning, relatedLocations: partial })
// @ts-expect-error missing errorHandler
D.carry(unavailable, { ...base, relatedLocations: partial })
// @ts-expect-error undeclared literal role
S.report(unavailable, { ...warning, relatedLocations: { ...roles, fallback: item } })
// @ts-expect-error undeclared literal role
D.carry(unavailable, { ...base, relatedLocations: { ...roles, fallback: item } })
// @ts-expect-error nonempty alternatives
S.report(unavailable, { ...warning, relatedLocations: { ...roles, alternatives: [] } })
// @ts-expect-error nonempty alternatives
D.carry(unavailable, { ...base, relatedLocations: { ...roles, alternatives: [] } })
// @ts-expect-error expected a single location
D.carry(unavailable, { ...base, relatedLocations: { ...roles, declaration: [item] } })
// @ts-expect-error expected a list
S.report(unavailable, { ...warning, relatedLocations: { ...roles, alternatives: item } })
// @ts-expect-error plain reports must omit relatedLocations
S.report(plain, { ...warning, relatedLocations: {} })
// @ts-expect-error plain carries must omit relatedLocations
D.carry(plain, { ...base, relatedLocations: {} })
// @ts-expect-error carry fixes the severity
D.carry(plain, { ...base, severity: 'warning' })
// @ts-expect-error severity required on report
S.report(unavailable, { ...base, relatedLocations: roles })
// @ts-expect-error a later related location also needs a message
S.report(unavailable, { ...warning, relatedLocations: { ...roles, alternatives: [item, { location }] } })
// @ts-expect-error omit relatedLocations rather than declaring an empty struct
D.make('fabsh/empty', { explain, relatedLocations: Schema.Struct({}) })
// @ts-expect-error only a struct of roles is accepted
D.make('fabsh/list', { explain, relatedLocations: many })
// @ts-expect-error merely an array, not nonempty
D.make('fabsh/array', { explain, relatedLocations: Schema.Struct({ bad: Schema.Array(one) }) })
// @ts-expect-error optional roles unsupported
D.make('fabsh/optional', { explain, relatedLocations: Schema.Struct({ bad: Schema.optional(one) }) })
// @ts-expect-error nested role maps unsupported
D.make('fabsh/nested', { explain, relatedLocations: Schema.Struct({ bad: relatedLocations }) })
// @ts-expect-error one unrelated field invalidates the whole declaration
D.make('fabsh/string', { explain, relatedLocations: Schema.Struct({ ok: one, bad: Schema.String }) })

type GenericRoles = Readonly<Record<string, D.RelatedLocation | readonly [D.RelatedLocation, ...D.RelatedLocation[]]>>
function forward(error: unknown) {
  const found: Option.Option<D.Carried> = D.fromError(error)
  if (Option.isSome(found)) {
    const fields: S.Fields = found.value.fields
    const roles: GenericRoles | undefined = fields.relatedLocations
    return S.report(found.value.declared, found.value.fields)
  }
}
const collect = Effect.gen(function* () {
  const reports: readonly D.Reported[] = yield* T.reported
  const service = yield* S.Diagnostics
  for (const report of reports) {
    const roles: GenericRoles | undefined = report.relatedLocations
    // @ts-expect-error a public Reported value is not a checked service input
    service.report(report)
  }
})
const provided: Effect.Effect<void> = Effect.provide(collect, T.layer)
