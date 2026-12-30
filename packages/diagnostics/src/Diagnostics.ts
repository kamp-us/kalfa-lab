/**
 * The service a package reports diagnostics to, and `report`.
 *
 * **Details**
 *
 * This file holds the contract only. Whoever runs the handler provides it: a command that prints, or the test Layer in `TestDiagnostics`. The package never prints and never logs.
 */
import { Context, Effect, Schema } from "effect";

import * as Diagnostic from "./Diagnostic.ts";
import { TypeId } from "./internal/declaration.ts";

// A reported diagnostic that came through `report`: its code was declared with `make`, and its fields passed
// `Reported`. The brand is declared, never made: no value outside this file can carry it, and it adds nothing at
// run time, so the value is a plain `Reported`. Neither name is exported.
declare const checked: unique symbol;

type Checked = Diagnostic.Reported & { readonly [checked]: true };

/**
 * Service that takes each diagnostic a package reports.
 *
 * **Details**
 *
 * The method takes only what `report` hands it, so no caller can skip `report`. A provider reads every field of a `Diagnostic.Reported`, and its function may be written over that type.
 *
 * @category services
 */
export class Diagnostics extends Context.Service<
  Diagnostics,
  { readonly report: (diagnostic: Checked) => Effect.Effect<void> }
>()("@kalfa/diagnostics/Diagnostics") {}

const schemaFor = (declared: Diagnostic.Declared) =>
  Schema.Struct({
    ...Diagnostic.Reported.fields,
    relatedLocations: declared.relatedLocations ?? Schema.optionalKey(Schema.Never),
  });

type Roles = Diagnostic.Declared["relatedLocations"];

/**
 * The fields of a report beside its code, as a caller writes them.
 *
 * @category models
 */
export type Fields<R extends Roles = Roles> = Omit<Diagnostic.Carried<R>["fields"], "severity"> & {
  readonly severity: Diagnostic.Severity;
};

/**
 * Reports one diagnostic through a declared code.
 *
 * **When to use**
 *
 * Use when a handler finds something to say about a location, or when it handles an error that carries a diagnostic, read with `Diagnostic.fromError`.
 *
 * **Details**
 *
 * The report is checked as a whole before the service sees it, and the service takes nothing that did not come through here. A blank message or hint, or a bad location, is a bug in the reporting code and not a condition a caller can handle, so the effect dies with the SchemaError that names the field, and nothing is reported.
 *
 * **Example** (Reporting a diagnostic)
 *
 * ```ts
 * import * as Diagnostics from "@kalfa/diagnostics/Diagnostics"
 * import { UnknownSetting } from "./codes.ts"
 *
 * export const warn = Diagnostics.report(UnknownSetting, {
 *   severity: "error",
 *   message: "The setting `service.prot` is not declared.",
 *   location: { _tag: "repo", path: ".config/settings.toml", line: 4 },
 *   hint: "Did you mean `service.port`?"
 * })
 * ```
 *
 * @category reporting
 */
export const report = Effect.fn("diagnostics.report")(function* <R extends Roles>(
  declared: Diagnostic.Declared<R>,
  fields: NoInfer<Fields<R>>,
): Effect.fn.Return<void, never, Diagnostics> {
  // Only a declaration built by make can choose the schema used for delivery.
  if (!Object.hasOwn(declared, TypeId) || declared[TypeId] !== TypeId) {
    return yield* Effect.die(new TypeError("Expected a declaration from Diagnostic.make"));
  }
  // Pick the top-level fields as before, but never strip an undeclared role inside relatedLocations.
  const { severity, message, location, hint } = fields;
  const decode = Schema.decodeUnknownEffect(schemaFor(declared), { onExcessProperty: "error" });
  const reported = yield* decode({
    code: declared.code,
    severity,
    message,
    location,
    hint,
    ...("relatedLocations" in fields ? { relatedLocations: fields.relatedLocations } : {}),
  }).pipe(Effect.orDie);

  yield* Effect.annotateCurrentSpan({
    "kalfa.diagnostics.code": reported.code,
    "kalfa.diagnostics.severity": reported.severity,
    // Only the kind of location, "repo", "home", "environment" or "flag": never a path or a name.
    "kalfa.diagnostics.location.type": reported.location._tag,
  });

  const diagnostics = yield* Diagnostics;

  // SAFETY: the only point where the brand goes on. The code came from a Declared, and the fields just passed Reported.
  yield* diagnostics.report(reported as Checked);
});
