# Find your way around fabsh

Start at **[AST.ts → Node](src/AST.ts)** for what the author wrote. Start at **[Definition.ts → Definition](../../lab/flow/fom/Definition.ts)** for what the runtime can do. [compileHandler](../../lab/flow/fom/compile.ts) turns one into the other using Program declarations. It takes an `AST.Handler`, not a string.

## Follow one line

In [ci.fab](../../examples/ci/ci.fab), a push supplies `sha`. Checks expects `commit`.

```fab
on @repo#pushed (
  -> { commit: .sha }
  -> @ci:run
  -> @repo:report
)
```

Print the actual tree without opening any Programs. The second command runs the example against a disposable Git checkout and Node tests. Run both from the repo root with Node 26 and pnpm 12.

```sh
sh packages/fabsh/run --ast examples/ci/ci.fab
./fabsh examples/ci/ci.fab
```

1. [read](src/internal/read.ts) scans the whole file. The last statement is an `AST.Handler`. `when` is `['repo', 'pushed']`. The first route contains one mapping and a call to `['ci', 'run']`. The success route calls `['repo', 'report']`.
2. [script.ts](../../lab/flow/fom/script.ts) rejects a reading with faults, then groups the nodes for this host. [engine.ts](../../lab/flow/fom/engine.ts) connects names like `ci` to Program declarations. [compile.ts](../../lab/flow/fom/compile.ts) checks that the event offers `sha` and that the resulting `commit` fits `run`. The `Definition` now has three steps: map, call, call. [Test the compiler with a tree and two valid recipients](../../lab/flow/fom/compile.test.mjs).
3. [run in fom.ts](../../lab/flow/fom/fom.ts) takes the definition, one actual event and the host that can make calls. It saves progress for this occurrence. The compiler never checks out a commit.

`@ci:run` itself is implemented in [checks.fab](../../examples/ci/programs/checks.fab). Its `AST.Operation` follows [linkOperation](../../lab/flow/fom/operation.ts) to `compileOperation`. A [forwarded operation](../../examples/questions/decision.fab) names an existing recipient instead. It has no body to compile.

## Where does a change belong?

| Change | Start here | Check it here |
| --- | --- | --- |
| What a node contains | [AST.ts](src/AST.ts), including `Node.cases` | [All example files against the schema](../../lab/fabsh/scripts/examples.mjs) |
| What counts as a word, quote or sign | [Source.ts](src/Source.ts), [scan.ts](src/internal/scan.ts) | [Reader tests](test/guard.test.mjs) |
| Which statements fit in a prompt, command or script | [read.ts → line](src/internal/read.ts) | [Calls and edges](test/input.test.mjs) |
| How to write `operations` or `events` | [declarations.ts](src/internal/declarations.ts) | [Operations](../../lab/flow/fom/operation.test.mjs), [emissions](../../lab/flow/fom/emission.test.mjs) |
| Where `?` or `on Error` can appear | [handler.ts](src/internal/handler.ts) | [Broken drafts and cursor positions](test/ast.test.mjs) |
| A field read, a mapping or `@ci:run` | [expressions.ts](src/internal/expressions.ts) | [Script comparisons](../../lab/fabsh/scripts/README.md) |
| What the cursor expects | [Reading.ts](src/Reading.ts), [cursor.ts](src/internal/cursor.ts) and the rule that consumes the token | [Cursor tests](test/ast.test.mjs) |
| Whether a script exposes the right answer operation | [script.ts → checkQuestions](../../lab/flow/fom/script.ts) | [Two reviewers with identical operations](../../lab/flow/fom/question.test.mjs) |
| Which Reviewer can answer which edit | [questions/programs.mjs](../../lab/flow/fom/questions/programs.mjs): `matchesReview` pairs the endpoints, `liveReviewer` checks pending edits | [Question room](../../lab/flow/fom/questions/check.mjs) |
| What runs or survives a restart | [Definition.ts](../../lab/flow/fom/Definition.ts), [fom.ts](../../lab/flow/fom/fom.ts) | [Restart tests](../../lab/flow/fom/restart.test.mjs) |

For example, insert `{ change: .change } ->` between `? ->` and `@right:answer` in [decision.fab](../../examples/questions/decision.fab). That's a grammar error at `?`. Instead, change only `operations resolve @right:answer` to `operations resolve @left:answer`. The syntax is valid. The checker points out that the question still needs `@right:answer`. Do not fix that by teaching the parser which Programs exist.

## Editor and agent callers

```ts
import { hint, read, type AST } from '@kalfa/fabsh'

const text = 'on @right#asks -> ? -> @right:answer'
const file = { path: 'decision.fab', revision: '007' }
const draft = read(text, 'script', file)
const node: AST.Node | undefined = draft.nodes[0]
if (node?._tag === 'question') console.log(node.call.target) // ['right','answer']
const slot = hint(text, 'script', text.indexOf('answer') + 2, file)
// slot.expected === 'operation', slot.actor === 'right'
```

`Reading` keeps source, tokens, nodes, normalized nodes and faults. [Normalization](src/internal/normalize.ts) expands grouped imports. A broken draft can retain good neighbors. A caller must reject **any** fault before execution. Reading does not grant permission to run. Hints describe what fits, not installed choices. Both APIs copy the source handle. Ranges count UTF-16 units from zero, with the end excluded.

In `prompt` and `exec`, `@mine:save --text kick` and `@mine save --text kick` are inputs. The colon must touch both names. `@mine:status -> @today.heard` is an edge instead. `@mine.active` reads an output. `@mine#saved` names an event, not a subscription. `on @mine#saved -> @inbox:notify` reads as the same handler in a prompt and a script. The [room](../../lab/flow/fom/prompt/connections.mjs) limits a prompt connection to one call.

## Earlier readers and checks

Adapted from [tea-fabrika's reader](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/fabsh/src). Earlier `@checks: changes -> @builder.fix` edges still have their own `cap` syntax. That does not add limits to `on` handlers. `Line` is the old type name for `AST.Node`. [parseRoute](src/internal/route.ts) projects the old two-call example from a handler, refusing anything it cannot represent. The [selector study](../../lab/flow/fom/selectors/subject.mjs) supplies a separate experimental wrapper around a shared field mapping. It is not runnable script syntax.

`sh packages/fabsh/run` packs the private package, installs it with Effect 4.2.2 in a fresh consumer and checks declarations, examples and tests. Add `--challenge` for altered readers. `sh packages/program/run --fom` checks compilation and execution. No product checkout is required.
