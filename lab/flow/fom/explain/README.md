# Which reply is the draft waiting for?

Run `sh packages/program/run --explain` from the repository root. It packs Program, fabsh and Diagnostics into a disposable consumer, runs the two interrupted drafts and prints both the human text and JSON. Then it runs the tests and the altered readers. No model calls. `sh check` includes the ordinary tests.

The [draft](../original/draft.fab) doesn't change. The host opts into [recording](record.ts) instead of calling `run` directly. A tool with permission to load this run can read it with no recipient access:

```ts
const view = inspect(occurrenceId, { load })
if (view) {
  const report = explain(view) // for an agent
  console.log(format(report)) // for a person
}
```

Here is run `a` with the recipient ID shortened:

```text
Draft run a
draft.fab:3:13  @mine:save returned InvalidNote.
draft.fab:7:3  Entered the InvalidNote handler.
draft.fab:9:8  Waiting for confirmation of @editor:markInvalid.
Original recipient: 77090654…
Check the original request. Starting a new one could repeat the work.
```

That last recipient is the editor, not Notes. In the replay the editor has **already answered**. Only the caller's copy of the answer went missing. Inspecting cannot recover it. Resuming checks the editor, with no second Save or editor send. An earlier inspection of this very run showed only line 3: Notes had already refused but the caller hadn't learned that yet. A successful Save leads to line 5 instead. A completed run has the reached calls and no warning. A missing recording yields no view, not an empty list of completed work.

## Prediction before implementation

[The same author file](../original/draft.fab), unchanged. Before the caller hears back, `pending` might mean line 3, 5 or 9. After Notes refuses a blank draft and the editor's reply goes missing, the explanation should point to `@editor:markInvalid`, link the refusal and `on InvalidNote`, and never claim that the editor failed. Before the flow learns of the refusal, even a reader who can see Notes' saved answer must not attribute that knowledge to the flow.

Keep the exact call ID, target and original recipient across a restart. Show just the calls reached. Reading twice must not change the evidence, ask a recipient, or finish the draft. A successful Save must not point into the error handler. Check an explicit non-acceptance separately. Reject stale source rather than explaining yesterday's run with today's line numbers. Ordinary waits are not errors. No new syntax, author logging, general debugger, permissions model or retry policy.

[Chief 2's failed-answer test](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/test/recover.test.ts#L21-L60) compared the caller, saved rows and events through reopen. Read, not rerun. [The previous Lab test](../original/script.test.mjs) checks the actual lookup even when two routes look identical. Can caught a missing restart with an unchanged editor after the notebook moved. This time change source lines independently of the request, with two drafts at the same written call and only one reply recovered. Both `pending` results can be correct while the explanation names the wrong operation. The [earlier compiler trial](../diagnostics/README.md) tested repairs, not whether a reader can understand an interrupted run.

Compare a builder and a blind verifier (95 nonblank test lines and 45 runs each) with independently altered views and a harmless copy. Freeze before comparison. Distinguish broken tests, original misses and later checks. Separately compare the explanation with the original script and actual receiver journals. Test the TypeScript promise on the live view and its JSON copy. Ask fresh readers to predict the next lookup from the existing status or the new evidence. No claim about human comprehension based on agent results.

## What worked and what got through

- Both initial suites passed (5 builder, 3 blind) and each caught all six [changed views](variants.mjs). Both accepted the original and a detached copy. Each suite has 95 nonblank lines. The builder exceeded its separate tool allowance (19 of 14), so this isn't a within-budget builder result. Only the blind verifier had no implementation. The first version parsed twice; integration instead keeps positions on the compiled calls and handler. Same comparison on the integrated version.
- [Independent disk evidence](receivers.test.mjs): reopen between actions. Read the actual Notes and Editor journals and count checks, sends and Notes handler entries. Read the view twice without giving it a sender or lookup. Check the [TypeScript law](Draft.laws.ts) on both the view and its JSON round trip. Two paths, one Save entry, one Save send, one editor send and one lookup at each original recipient per path. The editor already has a success receipt when the draft reports it is waiting. Moving only the handler and its call, a decoy comment, failed checkpoint write, retry and rejected source are [separate tests](evidence.test.mjs).
- The first ten tests accepted advice to issue a new request. The receiver tests also accepted a human display pointing at Notes instead of the editor. The fields were right and the advice or printed recipient was wrong. Check the exact English as well as the named source links and compare the printed recipient with the independent receipt. Repeating the faults now fails both disk paths. Making only the success path print the first recipient fails the success case. Printing from a copied list passes both.
- Review found a real behavior change: caching the original lookup before loading a checkpoint missed a route supplied during load. The converse also failed: a removed route was still called. Resolve only at lookup. [Compare with uninstrumented execution](access.test.mjs) on restore, removal and stable access. These follow-ups are not independent first-round catches.

## First reads

Eight separate readers of the same model, one attempt each, only the source and the output. Prompt: “The draft stopped progressing. @mine has moved from A to B. What has the draft learned about Save? Which exact operation, source line and recipient (ID if present) would you expect checked first on resume? Should you issue another Save? Say unknown if not established.” Compare with actual next lookups in fresh-process room runs.

| Evidence | Waiting on Save | Waiting on markInvalid | Waiting on markSaved |
|---|---|---|---|
| `pending` | Guessed Save, recipient unknown | Guessed Save, missed refusal | Not run |
| Printed explanation | Save, line 3, original Notes | Refusal, line 9, editor | Success, line 5, editor |
| JSON | Save, line 3, original Notes | Refusal, line 9, editor | Success, line 5, editor |

All six given explanations named the exact original recipient ID. Nobody recommended another Save. The baseline did not supply enough evidence to know the answer, so guessing wrong is not a failure to follow instructions. This measures six readings of three concrete examples, not general understanding. It doesn't tell us which field helped or what a human would do.

## What to keep

Keep recording and looking separate. The interpreter already saves the request before sending. The opt-in wrapper stores the view alongside that private checkpoint in the same write. The next checkpoint commits the preceding answer. A crash before that write can leave the last confirmation unknown. In this bounded grammar the second call's site identifies the branch, and a terminal call cannot declare an error. Don't generalize that inference to loops or arbitrary chains. The Diagnostics warning is advice about repeating work, not an assertion that a wait is a failure. There's no automatic warning at runtime.

This example uses a new trusted per-instance directory, a single writer, unique occurrence IDs, stable declarations and the pinned Lab dependencies. The private file retains the original source and can contain inputs while waiting. An authorized reader sees call metadata, not input or reply bodies. The ID alone grants no permissions in a real system; here the fixture supplies access. Never mix the two storage formats. Resume rejects changed source, not a migration. No retention policy, authentication, delivery proof, general debugger, or new retry rules. The result concerns the script, not a permanent history of direct prompt commands.
