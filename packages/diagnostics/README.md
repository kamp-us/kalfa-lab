# Report a typed error without the product

[Overnight](test/overnight.test.mjs) gives the command two errors with the same message and location. The author declares a code for each one. The command can report either without importing the error classes:

```ts
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import * as Diagnostics from '@kalfa/diagnostics/Diagnostics'
import { Effect, Option } from 'effect'

const handle = (failure: unknown) => Option.match(Diagnostic.fromError(failure), {
  onNone: () => Effect.fail(failure),
  onSome: ({ declared, fields }) => Diagnostics.report(declared, fields),
})
```

`Diagnostic.carry` attaches the declared code, message, place and hint to a failure through its `diagnostic` property. `Diagnostics.report` checks the fields before asking a service to record them. `TestDiagnostics.layer` collects reports for tests. `Hidden.Cause` keeps a private cause in memory and writes `<redacted>` to JSON. It does not scrub private data out of a message you wrote.

Run `sh packages/diagnostics/run` from the Lab root with Node 26 and pnpm 12. The runner builds the private package, packs it, deletes the build and installs the tarball offline into a separate project. The build may need network access to fill the pnpm cache. The consumer checks TypeScript declarations and runs Node tests against the installed exports with Effect 4.2.2. [How we challenged those checks](../../lab/diagnostics/README.md).

## What came across

The four runtime files and [MIT license](LICENSE) are unchanged from [kamp-us/tea-fabrika at 4aa4bf94e](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/diagnostics). We kept the four module paths and `./package.json`. We replaced workspace build settings with a local TypeScript build and lockfile. The Lab does not ship the product docs, source tree, CLI or workspace test setup in its tarball.

The sample errors and codes belong to the test. The compiler still throws `Unknown name $proposal` for both cases. This package still reports one place. It neither identifies the missing value nor adds related locations. No registry release or product change.
