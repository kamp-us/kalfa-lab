# Read a fabsh script without running it

This is the Lab baseline for the existing language. An editor can recover the original text, keep the good lines around a mistake and ask what belongs at the cursor. The public entry point exports two functions:

```ts
import { hint, read } from '@kalfa/fabsh'

const source = '@mine: saved -> @today.heard { id: id }'
const file = { path: 'notes.fab', revision: '007' }
const script = read(source, 'script', file)
const slot = hint(source, 'script', 9, file)
// slot.expected === 'event', slot.actor === 'mine'
// source.slice(slot.range.start, slot.range.end) === 'saved'
```

`read` returns tokens, parsed lines, normalized lines (for example, one per grouped import) and faults. `hint` describes a grammar position, not a list of installed choices. Both accept `prompt`, `exec` or `script`. The optional file identifies the source. Positions count UTF-16 code units from zero, with the end excluded. See the [typed consumer](test/blind-consumer.ts) and [short regression cases](test/guard.test.mjs).

With Node 26 and pnpm 12, run `sh packages/fabsh/run` from the repository root. It builds and packs the private package, removes the build directory and installs the tarball in a new project with Effect 4.2.2. It checks TypeScript declarations and runs the Node tests there. The first install needs the pinned dependencies cached or available from the registry. The consumer install runs offline. No product checkout or running service is needed.

**Keep a separate file handle for each revision.** `read` copies the handle. The existing `hint` keeps a reference to it. Mutating `file.revision` later can relabel an old hint, including a refusal, without another call. Pass `{ ...file }` to `hint` if the editor reuses a mutable object. The [retained result comparison](../../lab/fabsh/retained.mjs) shows this limitation in both readers.

## What was borrowed

Adapted from [kamp-us/tea-fabrika, `kalfa/fabsh/src` at 4aa4bf94e](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/fabsh/src). `Syntax.ts`, scanner, locations and normalization are unchanged. The public entry point, cursor and reader omit product-only work: tracking submitted starts for checking, matching answers, extracting mentions and collecting private argument context for Tab.

Reading a line does **not** validate declarations or authorize execution. A checker will need its own protection against a changed submission. Full completion will need more than `hint`. This package neither runs a shell nor accepts the Lab's proposed `on` chains. Keep this grammar as a comparison, not a decision about the new language.

[What the independent tests missed and how to repeat the comparison](../../lab/fabsh/README.md)
