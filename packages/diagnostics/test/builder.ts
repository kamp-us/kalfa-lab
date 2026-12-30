import { Effect, Option, Redacted } from "effect"
import * as D from "@kalfa/diagnostics/Diagnostic"
import * as S from "@kalfa/diagnostics/Diagnostics"
import * as T from "@kalfa/diagnostics/TestDiagnostics"
import * as H from "@kalfa/diagnostics/Hidden"

type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false
type Check<A extends true> = A
const declared = D.make("fabsh/unknown-name", { explain: "Not declared" })
const text = { message: "Unknown name $proposal", location: { _tag: "repo", path: "overnight.fab", line: 11 }, hint: "Use .reason" } as const
const fields = { ...text, severity: "warning" } satisfies S.Fields
const carried = D.carry(declared, text)
const found = D.fromError({ diagnostic: carried })
const report = S.report(carried.declared, carried.fields)
const read: Effect.Effect<readonly D.Reported[]> = T.reported.pipe(Effect.provide(T.layer))
const service = S.Diagnostics.of({ report: (_: D.Reported) => Effect.void })
const cause: typeof H.Cause.Type = Redacted.make(new Error())
type Contracts = [
  Check<Equal<typeof declared, D.Declared<undefined>>>,
  Check<Equal<typeof declared.code, D.Code>>,
  Check<Equal<keyof D.Reported, "code" | keyof S.Fields>>,
  Check<Equal<typeof carried, D.Carried<undefined>>>,
  Check<Equal<typeof carried.fields.severity, "error">>,
  Check<Equal<typeof found, Option.Option<D.Carried>>>,
  Check<Equal<S.Fields["severity"], "error" | "warning">>,
  Check<Equal<keyof S.Fields, "severity" | "message" | "location" | "hint" | "relatedLocations">>,
  Check<Equal<typeof report, Effect.Effect<void, never, S.Diagnostics>>>,
  Check<Equal<typeof T.reported, Effect.Effect<readonly D.Reported[], never, T.TestDiagnostics>>>,
  Check<Equal<typeof H.Cause.Type, Redacted.Redacted<unknown>>>,
  Check<Equal<typeof H.placeholder, "<redacted>">>
]
S.report(declared, { ...fields, location: { _tag: "home", path: "~/plan", line: 1, column: 2 } })
// @ts-expect-error an unchecked string is not a Code
const raw: D.Code = "fabsh/unknown-name"
// @ts-expect-error a string is not a declared code
S.report("fabsh/unknown-name", fields)
// @ts-expect-error even a branded code needs a declaration
S.report(declared.code, fields)
// @ts-expect-error matching public fields do not declare a code
S.report({ code: declared.code, explain: declared.explain }, fields)
// @ts-expect-error caller cannot bypass the checked report boundary
service.report({ code: declared.code, ...fields })
// @ts-expect-error report requires its service
Effect.runSync(report)
// @ts-expect-error no severity on carried input
D.carry(declared, { ...text, severity: "warning" })
// @ts-expect-error a string cannot be carried as a declaration
D.carry("fabsh/unknown-name", text)
// @ts-expect-error hint is required
S.report(declared, { severity: "error", location: text.location, message: text.message })
// @ts-expect-error no third severity
S.report(declared, { ...fields, severity: "info" })
const variable = { _tag: "environment", name: "PORT", line: 1 } as const
const flag = { _tag: "flag", name: "-x", column: 1 } as const
// @ts-expect-error variables have no line, even via a wider object
S.report(declared, { ...fields, location: variable })
// @ts-expect-error flags have no column
S.report(declared, { ...fields, location: flag })
// @ts-expect-error absent line cannot be supplied as undefined
S.report(declared, { ...fields, location: { ...text.location, line: undefined } })
// @ts-expect-error cause must be redacted
const exposed: typeof H.Cause.Type = new Error()
