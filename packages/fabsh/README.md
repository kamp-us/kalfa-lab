# Read a fabsh script without running it

An editor can recover the original text, keep the good lines around a mistake and ask what belongs at the cursor. `read` and `hint` share a grammar:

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

In `prompt` and `exec`, `@mine:save --text "lower kick"` reads as the same `input` as `@mine save --text "lower kick"`. Both sides of the call colon must touch their names. `@mine:status` is a complete input without arguments. An arrow makes `@mine:status -> @today.heard` an edge instead. `@mine:` still asks for an event, and `@mine: status` still expects an arrow. The `script` grammar is unchanged. See the [input and edge checks](test/input.test.mjs).

With Node 26 and pnpm 12, run `sh packages/fabsh/run` from the repository root. It builds and packs the private package, removes the build directory and installs the tarball in a new project with Effect 4.2.2. It checks TypeScript declarations and runs the Node tests there. The first install needs the pinned dependencies cached or available from the registry. The consumer install runs offline. No product checkout or running service is needed.

**Keep a separate file handle for each revision.** `read` copies the handle. The existing `hint` keeps a reference to it. Mutating `file.revision` later can relabel an old hint, including a refusal, without another call. Pass `{ ...file }` to `hint` if the editor reuses a mutable object. The [retained result comparison](../../lab/fabsh/retained.mjs) shows this limitation in both readers.

In `prompt` and `exec`, `@mine.active` reads as `output` and `@mine#saved` as `eventReference`. The latter names an event. It does not start a subscription. The Lab room uses it for an explicit `--history` inspection. Neither expression alone is a script statement. An event edge still has its own input target after the arrow.

## What was borrowed

Adapted from [kamp-us/tea-fabrika, `kalfa/fabsh/src` at 4aa4bf94e](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/fabsh/src). `Syntax.ts`, scanner, locations and normalization are unchanged. The public entry point, cursor and reader omit product-only work: tracking submitted starts for checking, matching answers, extracting mentions and collecting private argument context for Tab.

Reading a line does **not** validate declarations or authorize execution. A checker will need its own protection against a changed submission. Full completion will need more than `hint`. This package does not run a shell. Keep this grammar as a comparison, not a decision about the new language.

## One experimental route

`parseRoute(source)` takes the handler portion of the [Overnight replay](../../lab/flow/overnight.fab), not its imports or starts. The [test host](../../lab/flow/host.ts) reads those with `read`. It uses the same scanner and cursor but accepts only one grouped event handler with two calls and one error handler. It returns the written endpoints and error tag, or throws on the first fault. The [Lab compiler](../../lab/flow/compile.ts) checks those names against Program declarations. The package still has no Program dependency. [This test](test/route.test.mjs) shows where the two grammars differ.

[What the independent tests missed and how to repeat the comparison](../../lab/fabsh/README.md)
