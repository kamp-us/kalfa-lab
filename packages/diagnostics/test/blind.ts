import { Effect, Option, Redacted, Schema } from 'effect'
import * as D from '@kalfa/diagnostics/Diagnostic'
import * as S from '@kalfa/diagnostics/Diagnostics'
import * as T from '@kalfa/diagnostics/TestDiagnostics'
import * as H from '@kalfa/diagnostics/Hidden'

const declared = D.make('fabsh/unknown-name', { explain: 'Check the source.' })
const details = { message: 'Unknown name $proposal', hint: 'Use .reason',
  location: { _tag: 'repo', path: 'overnight.fab', line: 11 } } as const
const fields = { ...details, severity: 'warning' } satisfies S.Fields
S.report(declared, { ...fields, location: { _tag: 'home', path: '$CACHE/file', line: 1, column: 2 } })
S.report(declared, { ...fields, location: { _tag: 'environment', name: 'HOME' } })
S.report(declared, { ...fields, location: { _tag: 'flag', name: '-x' } })
const carried: D.Carried = D.carry(declared, details)
const found: Option.Option<D.Carried> = D.fromError(new Error())
const submit = S.report(declared, fields)
const checked: Effect.Effect<void, never, S.Diagnostics> = submit
const program = Effect.gen(function* () {
  const service = yield* S.Diagnostics
  if (Option.isSome(found)) yield* S.report(found.value.declared, found.value.fields)
  yield* S.report(carried.declared, { ...fields, severity: 'error' })
  const records = yield* T.reported
  const view: readonly D.Reported[] = records
  for (const record of view) {
    const code: string = record.code
    const location: string = D.formatLocation(record.location)
    // @ts-expect-error a collected record is not permission to bypass validation
    service.report(record)
  }
  // @ts-expect-error the collector does not grant write access
  records.push()
})
const ready: Effect.Effect<void> = Effect.provide(program, T.layer)
const hidden = Schema.decodeUnknownSync(H.Cause)(Redacted.make('private'))
const redacted: Redacted.Redacted<unknown> = hidden

type Typed<A> = 0 extends (1 & A) ? false : true
type Check<A extends true> = A
type PublicTypes = Check<Typed<typeof declared> | Typed<D.Declared> | Typed<D.Carried> |
  Typed<ReturnType<typeof D.fromError>> | Typed<typeof submit> | Typed<S.Diagnostics> |
  Typed<S.Fields> | Typed<D.Reported> | Typed<typeof T.reported> | Typed<typeof hidden> |
  Typed<D.Reported['code']> | Typed<D.Reported['location']> | Typed<D.Carried['fields']>>
// @ts-expect-error a code is not a declaration
S.report('fabsh/unknown-name', fields)
// @ts-expect-error service must be provided
const unprovided: Effect.Effect<void> = submit
// @ts-expect-error no info severity
S.report(declared, { ...fields, severity: 'info' })
// @ts-expect-error hint is required
S.report(declared, { severity: 'error', message: 'Missing', location: details.location })
// @ts-expect-error a flag has a name, not a path
S.report(declared, { ...fields, location: { _tag: 'flag', path: '--port' } })
// @ts-expect-error location is required
S.report(declared, { severity: 'error', message: 'Missing', hint: 'Check.' })
// @ts-expect-error message must be text
S.report(declared, { ...fields, message: 42 })
// @ts-expect-error a declaration needs an explanation
D.make('fabsh/unknown-name', {})
// @ts-expect-error a carrier also requires a declaration
D.carry('fabsh/unknown-name', details)
