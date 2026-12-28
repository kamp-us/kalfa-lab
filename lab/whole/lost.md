# Archive succeeded. Which Undo belongs to me?

## Before the run

**Editor's promise.** After another editor archives a second note, the first editor can recover the original Archive target without seeing it in advance. Using that target should restore only the first note. Neither reading an answer nor reopening with an answer already saved should run its handler again.

I read [Chief 2's original five-message test](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-week/week.test.ts#L234-L252), not a rerun. Copying just the visible list gave eggs the old ID of milk. Retrying Archive then hid eggs. [The complete Notes trial](README.md) kept the original target. [The Save trial](../../packages/program/test/failures.ts) used `OutcomeUnknown` for an uncertain write. Neither proves a caller can recover the right Undo without the target after a second Archive.

Use two identical notes in both orders. Lose the storage acknowledgement just after saving the first Archive answer. As a contrast, interrupt before the answer lands. Keep only the actual `OutcomeUnknown` and original note ID for the first editor, not the target. Restart. The other editor archives the remaining note. Restart again. Try the same pending request against another notebook where the same request and note IDs are already in use. Expect uncertainty, not a button or a new submission. On the original, reject a different input, look up the saved result, use it, recover it again and try a new stale click. Verify the second target is still usable.

I expect a saved answer to cost one Archive handler invocation for the first note, a missing answer two, and each to yield one durable Archive event for that note. Count actual handler entries before storage, observe the attempted write and its receipt outside the failing callback, compare journals before and after lookups, and check the exact intermediate active lists. Try a wrong target, a wrong notebook, an extra execution and a valid alternative. Use the existing single-reader Lab host. No rendered UI or migration claim.
