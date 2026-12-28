# A failed Save that counts once

The draft says `check cart.ts`. Save writes note 7 and queues `saved`. Clearing the draft fails. Can we keep the attempt count but discard the edit, even if the caller never gets the answer?

In the experimental build, yes. **Move the error one line past the transaction and the same `CannotClear` reply leaves note 7 saved.** A caller cannot infer that nothing changed from the error alone.

The idea in [Book.ts](Book.ts), without the switches for the other cases:

```ts
yield* attempts.update(n => n + 1)
return yield* Effect.tx(Effect.gen(function* () {
  const note = yield* save(yield* draft.get)
  yield* clear(fail)
  return note
}))
```

[The patch](workspace.patch) changes a temporary copy of Program, not the package. Each operation attempt gets one private `TxRef` for pending writes and events. `Effect.tx` groups changes to that temporary value. Tea saves the remaining writes and events with the reply, including a declared error. Nothing writes to disk inside `Effect.tx`.

## Replay

From the repo root with Node 26, pnpm 12 and Git:

```sh
sh lab/tx/run             # both packed builds, 24 cases each plus the counter example
sh lab/tx/run --legacy    # expected to fail on the experimental build
```

`--legacy` runs the [existing late refusal test](../../packages/program/test/consumer.test.ts#L179-L213) unchanged. Look for the exact failure: `active` contains `{ id: 7, text: 'reject' }` instead of `[]`. A build error or a missing test proves nothing. The ordinary `sh check` still runs against the unmodified package.

## What survived the first restart?

Each cell shows **attempts / notes**. A saved note means the draft cleared, `saved` was recorded and the next Save got ID 8. Without a note the draft stayed, there was no `saved` and the next Save got 7.

| First request | Reply | Current | Experiment |
| --- | --- | --- | --- |
| Clear fails inside the block, Save has its own block | CannotClear | 0 / 0 | 1 / 0 |
| Same failure, plain Save | CannotClear | 0 / 0 | 1 / 0 |
| Remove the outer block | CannotClear | 0 / 0 | 1 / 1 |
| Fail after the outer block succeeds | CannotClear | 0 / 0 | 1 / 1 |
| Catch the inner Clear error inside the outer block | note 7 | 1 / 1 | 1 / 1 |
| No error | note 7 | 1 / 1 | 1 / 1 |

The [runner](attempt.ts) exits a Node process just before or just after appending the answer. The first case runs the handler twice, the second once. Repeat both with and without a `tried` event outside the transaction. Six rows times four histories. Both builds matched their own predictions. Only the last two rows agree across builds.

[The observer](check.mjs) checks the saved answer, writes, events, application record and handler entries separately. It reads current state before retrying the first request. Then it makes a fresh Save, restarts again and replays both IDs. A replay must leave the journal and state alone. In the no-error case both requests carry the same input but must give back different notes.

## What the first check missed

In separate temporary copies of the packed prototype, we changed only how the host looked up an existing request. Returning the oldest answer with the same operation and input passed all 24 histories. The reviewer noticed we only asked for the first answer again. After the second restart, asking for both IDs caught that mistake in all four `ok` histories: the second caller got 7 instead of 8. Returning the newest matching answer failed the same four in both checks. The other 20 histories use different inputs.

We also tried appending events outside the `TxRef` so they survived rollback (8 mismatches) and dropping every event on refusal (12). The plain and nested Saves agreed when Clear failed. These were local challenges, not changes to Program or extra builds run by the script.

## What a second verifier saw

In a separate trial after the replay fix, two fresh agents got the same behavior brief. One built from the pre-PR package. The other got the old type declarations, not the implementation or our checks. We froze their work before running it together. Both builds used a temporary `TxRef`, but the new builder always wrote the changes into a refusal, even when empty. The 24 original cases and 15 independently written cases each accepted both experimental builds.

We then compared seven deliberately broken copies of the PR build. These were local checks, not defects found in the package. A number counts histories that exposed that mistake. The two suites have different histories and budgets. Don't add the rows or compare percentages.

| Planted mistake | Original (24) | Independent (15) |
| --- | ---: | ---: |
| Read old state inside a block | 0 | 1 |
| Keep events from a failed block | 8 | 7 |
| Drop every event on refusal | 12 | 6 |
| Replay the oldest answer for matching input | 4 | 0 |
| Replay the newest answer for matching input | 4 | 15 |
| Lose the latest answer when earlier input differed | 20 | 0 |
| Accept changed input for an existing ID | 0 | 0 |

The new verifier changed the **same counter** on both sides of the transaction. A stale read lost the first increment: 100 instead of 101. But it only replayed the older request after reopening, repeating our first miss. Both suites missed the conflict already covered by [the ordinary package test](../../packages/program/test/consumer.test.ts#L163-L172).

Keep both checks. [The reduced case](overlap.ts) runs after the original 24. It checks the count and reply separately, replays both IDs and changes the input on one of them. Caching the first read without invalidating it left the count at 101 but returned 1. This extra case caught both stale reads and the missed conflict. The command replays the reduced case, not the whole two-agent trial.

The comparison used local files with one writer, Effect 4.2.2 and the Lab's pinned Tea 0.44.0. The reduced case uses an in-memory journal. Events here are saved records, not proof of delivery. No network calls, external side effects, migration, or change to initializer rollback were tested. [Earlier evidence and predictions](question.md).
