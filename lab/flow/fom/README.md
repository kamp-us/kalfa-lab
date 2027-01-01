# Which comment needs a decision?

Run `sh packages/program/run --fom` from the repo root with Node 26, pnpm 12 and `patch`. This packs the Lab packages, runs the mapped example and the two suites, then challenges both suites with broken versions. `VERBOSE=1` prints the failed assertions. The ordinary `sh check` includes the example and both suites but not the deliberate faults. `sh packages/program/run --overnight` still runs the [original file](../overnight.fab).

[Which `$proposal` should I fix?](diagnostics/README.md) `sh packages/program/run --diagnostics` checks two failed reads, then verifies the edits that first-time readers submitted. The file checker now uses the packed Diagnostics package. Anonymous compiler snippets still have no file location.

The old Repair returned the entire comment with its reason. In [this example](overnight.fab) Repair can refuse with only a reason. Feedback takes a record, not Repair's error. These are different declarations, not a migration of an old notebook. The script supplies the missing connection:

```fab
on @pr#commented (
  $comment -> @repair:propose
           -> @verifier:verify

  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)
```

Change just `$comment.id` to `$comment.revision` in a fresh job. Both fields are nonempty strings. Feedback should now receive the revision instead of the ID. It's a bad choice for the author but a useful check on the runner: a hardcoded ID would pass the original example.

## From the file to Feedback

1. [The script reader](script.ts) takes imports and starts from the packed fabsh reader. [The shared launcher](engine.ts) checks every handler before opening Programs. The [handler parser](parse.ts) consumes its tokens, not the old two-call `parseRoute` result. This grammar lives in the Lab. The reader package itself hasn't learned mappings.
2. [The checker](compile.ts) uses the selected Program declarations. It gives the event and the refusal distinct IDs in the Flow Object Model (FOM), the data describing the checked steps. The map points at those IDs and the fields `id` and `reason`. The actual values belong to one event, not to the definition. The name of a successful proposal is unavailable on refusal. The same `$proposal.patch` that works before verification fails there before opening any Program.
3. [The interpreter](fom.ts) follows those steps. It saves each request with its input, ID, operation, recipient and the values needed to continue. A stored site tells it where to resume without rerunning earlier mappings. An interrupted send permits lookup, not another send. Only explicit non-acceptance from a send permits a retry. Crashing after save but before delivery can leave the job pending.
4. [The local adapter](overnight.ts) supplies the Programs. The [child](restart.mjs) uses a recorded comment and reviewed patch, then modified inputs for two refusals. Checks runs the local patch replay. No live review, paid agent or remote delivery.

The [restart test](restart.test.mjs) kills a process after computing the first flag but before saving the request. On restart the runner retrieves the refusal and evaluates the map once. Feedback receives `second` with `No reviewed patch for this revision`. Next, Feedback saves `third` with `Missing context` and the child exits before the caller sees the reply. Recovery retrieves that exact answer with zero map evaluations. Two further opens add no flags. The test compares handler entries with emitted events and challenges those checks separately and together on altered recordings.

## What the checks missed

[Prediction and prior work](prediction.md) · [first submissions](https://github.com/kamp-us/kalfa-lab/tree/1778f72dcf7bd294824eff938efb37748707a99e/lab/flow/fom) · [controls](challenge/cases.json)

A builder, blind verifier and fault author worked in separate folders from the same contract. Only the builder saw the baseline. On the original, the builder used 52 compiler calls and 43 runner entries. The verifier used 60 and 47. Both accepted the original and a copy that wraps the saved state in another record. The suites use simulated delivery. The process replay above is separate.

| Trial | Builder | Blind verifier |
|---|---|---|
| Frozen: eight active faults | 7 caught, 1 inconclusive | 8 caught |
| Frozen: change the event on resume | No effect | No effect |
| Corrected harness: nine faults | 9 caught | 9 caught |

The first stale-event control changed the incoming event, but recovery used a saved value. Neither suite could detect a difference that never reached a request. The corrected control replaces the saved event slot with the latest event. Both suites caught it. The builder's simulated interruption also fired on an unexpected second send. That error invalidated its silence score even though other assertions failed. The follow-up trips the interruption once and expressly rejects further sends.

Both suites caught a second evaluation **reported by the runner**. What if the callback stayed silent? In a disposable copy, insert this before the resume skip in `execute`:

```ts
if (resume && step.kind === 'map' && chain !== definition.chain) evaluateMapping(step, values)
```

All 50 focused tests passed with that fault before adding an independent count. The restart child now asks Node's local profiler how often `evaluateMapping` actually ran. The same edit failed with one call instead of zero. Missing coverage fails the check. This observes that function in this build, not all possible ways to recompute a value. The extra fault is separate from the nine automated controls.

An independent review found two other gaps. A well-typed edit could call `receive` instead of `flag` and feed another comment into the job. The Overnight adapter now checks its operation names before launch. And a direct error containing a number decoded from a string could fail on retry: the code tried decoding the number a second time. The [two regressions](follow.test.mjs) failed before the fixes. The legacy direct case retains a local error class to restore the decoded fields. There is no portable definition format yet.

## Limits and next check

[Run a whole script](composition/README.md) with one or more grouped handlers. The shared reader keeps a nested refusal inside its handler. The Remind host supports one receiving call per destination. [Run either file with `./fabsh`](demo/README.md). Overnight and Remind share startup and dispatch. Each fixture still decides how to store progress and supply events.

A [scripted operation](../../../examples/overnight/programs/repair.fab) can pass through one declared error class from its final call. Its caller must handle that error if it starts from an event. Earlier calls in the operation still have to be infallible. This experiment does not combine several possible error classes or add handlers inside operation bodies. `sh lab/flow/fom/composition/run --repair` compares the unchanged Overnight caller with native and scripted Repair, including a lost proposal and a lost refusal. The old direct Overnight runner still uses native Repair.

Within a single handler, the evaluator supports one or more main calls. Only the first can declare a failure, with a matching single-call handler. Each call can have consecutive field maps. A mapping before the first call can read a declared output via the host. [Try the editable mix script](chains/demo/README.md) with `./play`. Required record fields only, no nested reads or general schema compatibility. Direct schemas and mapped field schemas must match by identity. Trusted JSON values, unchanged source and declarations, single writer. The original direct job still uses its own parser and compiler. It shares disk helpers with the mapped example. No output reads after a call, Rust builder, installed room or human learnability result.

Keep the changed-field replay and the independent evaluator count. Drop the inert stale-input control. The [output replay](chains/output-blind.test.mjs) changes the notes between requests. Recovery looks up the saved input. The next event reads the new rows. The test supplies those rows, while the mix demo reads a running Notes Program.
