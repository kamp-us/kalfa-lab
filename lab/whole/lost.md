# Archive succeeded. Which Undo belongs to me?

[The caller](lost.ts) · [The four checks](lost.test.ts) · [The complete Notes app](../../examples/notes/whole/Notes.ts)

The original editor got the right target back. The important part was keeping the notebook identity alongside the request ID. This example follows [the agreed Archive action](../desk/README.md). It tests the action behind a button, not a rendered button.

## Before the run

**Editor's promise.** After another editor archives a second note, the first editor can recover the original Archive target without seeing it in advance. Using that target should restore only the first note. Neither reading an answer nor reopening with an answer already saved should run its handler again.

I read [Chief 2's original five-message test](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-week/week.test.ts#L234-L252), not a rerun. Copying just the visible list gave eggs the old ID of milk. Retrying Archive then hid eggs. [The complete Notes trial](README.md) kept the original target. [The Save trial](../../packages/program/test/failures.ts) used `OutcomeUnknown` for an uncertain write. Neither proves a caller can recover the right Undo without the target after a second Archive.

Use two identical notes in both orders. Lose the storage acknowledgement just after saving the first Archive answer. As a contrast, interrupt before the answer lands. Keep only the actual `OutcomeUnknown` and original note ID for the first editor, not the target. Restart. The other editor archives the remaining note. Restart again. Try the same pending request against another notebook where the same request and note IDs are already in use. Expect uncertainty, not a button or a new submission. On the original, reject a different input, look up the saved result, use it, recover it again and try a new stale click. Verify the second target is still usable.

I expect a saved answer to cost one Archive handler invocation for the first note, a missing answer two, and each to yield one durable Archive event for that note. Count actual handler entries before storage, observe the attempted write and its receipt outside the failing callback, compare journals before and after lookups, and check the exact intermediate active lists. Try a wrong target, a wrong notebook, an extra execution and a valid alternative. Use the existing single-reader Lab host. No rendered UI or migration claim.

## Result

Run `sh packages/program/run` from the Lab root. The same cases run under `sh check` and the single-read build of `sh experiments/tea-candidate/run --program`. Each history uses five processes and two file journals with one writer at a time.

1. Save notes 7 and 8 with the same text. For the note 8 case, archive and restore 7 first. This makes the next target 42 instead of 41. Interrupt request `007` just before the answer append or lose acknowledgement just after it. The editor saves `OutcomeUnknown` (notebook and request ID) and the original note ID. The observer checks the attempted write separately.
2. Reopen before any caller asks for the answer. One note is active. Another editor archives that note under request `7`. Both notes are now hidden.
3. Try recovery in a different notebook with overlapping note IDs. First the request is absent. Then deliberately archive the corresponding note using the same request ID so the answer exists there too. Both lookups leave that notebook unchanged and return the original uncertainty.
4. Return to the original notebook. A changed input gets `RequestConflict`. Recover the target and use it. Only the original editor's note comes back.
5. Reopen. The lookup still returns the first target. A new click on it gets `Unavailable`. The other editor's target restores the other note.

| Request `007` | Before saving | Lost acknowledgement after saving | Recovered target | Active after first Undo |
| --- | --- | --- | --- | --- |
| Archive 7 | 2 handler entries | 1 handler entry | 41 | 7 |
| Archive 8 | 2 handler entries | 1 handler entry | 42 | 8 |

In all four histories there is one durable Archive event for that request. The extra execution in the first column happens on reopen, not at lookup. Seeing one event does not establish one execution. These are simulated journal errors on a real file, not network loss, power loss, or a caller crash before it can persist the uncertainty.

## Roadmap · 4 of 4

Still reviewing the typed caller. No new author API. This uses `host.recover(pending).operations.archive({ id: note })` on the existing Lab host. It returns the declared result, not a new kind of Undo. The caller chooses where to use that target. No product migration.

## What changes after this review?

The builder brought over the previous review's independent handler count. It caught a rerun that a saved reply alone would miss. But the first checker tried the replacement only after the same request existed there. Independent review pointed out that a fallback could secretly resubmit and still report uncertainty. I ran [the fallback](lost-fallback.patch) on [that revision](https://github.com/kamp-us/kalfa-lab/commit/c0008cbbae652b7de3afaa5e5e1bceacece6bd51). It passed all four. Now the test tries the absent ID first, checking both active notes and the journal before deliberately creating the collision. All four reject the fallback.

Apply one patch per disposable copy, for example `git apply lab/whole/lost-rerun.patch`, and run `sh packages/program/run`. All six controls compiled.

| Change | Four lost-reply cases |
| --- | --- |
| [Rerun a settled Archive](lost-rerun.patch) | Fails the two saved-answer cases on extra handler entry |
| [Substitute the second target](lost-latest.patch) | Fails all four, wrong target and wrong restored note |
| [Submit instead of looking up](lost-wrong.patch) | Fails all four in the replacement |
| [Resubmit on uncertainty and discard the reply](lost-fallback.patch) | Fails all four, same uncertainty but a note disappeared |
| [Copy the recovered target](lost-copy.patch) | Passes all four |
| [Resend only on the original, already answered request](lost-no-lookup.patch) | Passes all four. Identical observable behavior here, not evidence that resubmission is safe elsewhere |

Next case, not tested here: recover edit 41 in the correct notebook, switch notebooks, then click Undo. Both notebooks can have an edit 41. Inspect each notebook immediately after the click. An apparently successful click in the wrong notebook is a failure.
