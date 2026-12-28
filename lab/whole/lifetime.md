# Does a held Undo survive closing the notebook?

## Before the run

The [live editor](../../examples/notes/whole/editor.ts) captures a client and a target. Its promise is not to substitute the current selection for the original notebook. That doesn't say whether a client from an old session is still usable. This is a Lab host question, not a new button lifetime policy.

I read [Chief 2's held action](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-week/week.test.ts#L255-L281) again, not a rerun. After a normal restart the caller sent the old edit ID through the **new** connection and the old Save action worked. This time keep the **old client** as well. [Can's timing challenge](https://github.com/kamp-us/kalfa-lab/pull/35#issuecomment-8134930032) suggests closing A both after receiving the action and while its recovered reply is held back.

Both notebooks have edit 41 for note 7. Select B and close A's host scope. Reopen A's file journal under a new scope. Run the original action without changing focus. Bound the wait and distinguish success, typed refusal, interruption, defect and timeout. I expect no silent redirection, no handler entry or new journal work on the old click and no automatic reconnection. I am less certain whether a closed client gives `NotAccepted` or interrupts the wait. Don't call either a domain refusal. Check the old session too, not just the new hosts. Recover again on the reopened host with the original request, use that action, and prove the other notebook remains independently usable. Compare a wrong destination, a different failure channel and a valid alternative. Keep Program unchanged for this trial.
