# Report a typed error without the product

[Try the local demo](../../lab/diagnostics/locations/demo/README.md) with `sh packages/diagnostics/run --demo`. The page runs the installed package without a server.

[Overnight](test/overnight.mjs) gives the command two errors with the same message and location. The author declares a code for each one. The command can report either without importing the error classes:

```ts
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import * as Diagnostics from '@kalfa/diagnostics/Diagnostics'
import { Effect, Option } from 'effect'

const handle = (failure: unknown) => Option.match(Diagnostic.fromError(failure), {
  onNone: () => Effect.fail(failure),
  onSome: ({ declared, fields }) => Diagnostics.report(declared, fields),
})
```

## Give one error several locations

The author knows that a value can be named on the successful path but unavailable after a refusal. Name those relationships once:

```ts
import { Schema } from 'effect'

const unavailable = Diagnostic.make('fabsh/unavailable-value', {
  explain: 'A refused call has no success value.',
  relatedLocations: Schema.Struct({
    declaration: Diagnostic.RelatedLocation,
    errorHandler: Diagnostic.RelatedLocation,
  }),
})

const location = { _tag: 'repo', path: 'overnight.fab', line: 11 } as const
const diagnostic = Diagnostic.carry(unavailable, {
  message: '$proposal is unavailable on this path.', location,
  hint: 'Use .reason from the refusal.',
  relatedLocations: {
    declaration: { location: { ...location, line: 8 }, message: 'Named on success.' },
    errorHandler: { location: { ...location, line: 10 }, message: 'Repair refused.' },
  },
})
```

`diagnostic.fields.relatedLocations.declaration` is required here. For several possible sources use `sources: Schema.NonEmptyArray(Diagnostic.RelatedLocation)`. A one-item list stays a list. A code without related information omits `relatedLocations` from the declaration and report. Use the provided schema, not a new struct with the same fields. Optional roles, empty structs and nested groups aren't supported.

`carry` keeps the data unchecked beside the error. `Diagnostics.report` validates every role against its declaration **before** calling the service, including names that TypeScript could miss in a wider variable. The [generic command](test/command.ts) works with either a single item or a list. It doesn't know the roles. `Diagnostic.Reported` describes readable records, not the required role names for a particular code. It cannot certify which line is correct. Only the author knows that.

## Using the Lab package

This Lab revision breaks callers of the [original package](https://github.com/kamp-us/kalfa-lab/pull/61). Use `Location`, `location` and `formatLocation` instead of `Place`, `place` and `formatPlace`. Keep the result of `make` intact. Copying it with object spread loses its declaration marker. Let TypeScript infer the declaration and use `satisfies Diagnostics.Fields` rather than widening an input to `Diagnostics.Fields` before reporting it. A generic command can still forward the pair returned by `fromError`.

`Diagnostics.report` checks the fields before asking a service to record them. `TestDiagnostics.layer` collects reports for tests. `Hidden.Cause` keeps a private cause in memory and writes `<redacted>` to JSON. It does not scrub private data out of a message you wrote.

Run `sh packages/diagnostics/run` from the Lab root with Node 26 and pnpm 12. The runner builds the private package, packs it, deletes the build and installs the tarball offline into a separate project. The build may need network access to fill the pnpm cache. The consumer checks TypeScript declarations and runs Node tests against the installed exports with Effect 4.2.2. [How we challenged those checks](../../lab/diagnostics/locations/README.md).

## What came across

The original four runtime files and [MIT license](LICENSE) came from [kamp-us/tea-fabrika at 4aa4bf94e](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/diagnostics). We kept the four module paths and `./package.json`. We replaced workspace build settings with a local TypeScript build and lockfile. The Lab does not ship the product docs, source tree, CLI or workspace test setup in its tarball.

The sample errors and codes belong to the test. The compiler still throws `Unknown name $proposal` for both cases. The caller supplies the locations. Neither the compiler nor the product CLI uses this Lab API. No registry release or product change.
