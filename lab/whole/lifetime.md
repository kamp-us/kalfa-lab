# Does a held Undo survive closing the notebook?

**The edit survived. The old client didn't reconnect.** [The test](switch.test.ts) runs the old action, then asks for the same Archive answer through the reopened notebook. Only the second action reaches the Undo handler.

## Before the run

The [live editor](../../examples/notes/whole/editor.ts) captures a client and a target. Its promise is not to substitute the current selection for the original notebook. That doesn't say whether a client from an old session is still usable. This is a Lab host question, not a new button lifetime policy.

I read [Chief 2's held action](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-week/week.test.ts#L255-L281) again, not a rerun. After a normal restart the caller sent the old edit ID through the **new** connection and the old Save action worked. This time keep the **old client** as well. [Can's timing challenge](https://github.com/kamp-us/kalfa-lab/pull/35#issuecomment-8134930032) suggests closing A both after receiving the action and while its recovered reply is held back.

Both notebooks have edit 41 for note 7. Select B and close A's host scope. Reopen A's file journal under a new scope. Run the original action without changing focus. Bound the wait and distinguish success, typed refusal, interruption, defect and timeout. I expect no silent redirection, no handler entry or new journal work on the old click and no automatic reconnection. I am less certain whether a closed client gives `NotAccepted` or interrupts the wait. Don't call either a domain refusal. Check the old session too, not just the new hosts. Recover again on the reopened host with the original request, use that action, and prove the other notebook remains independently usable. Compare a wrong destination, a different failure channel and a valid alternative. Keep Program unchanged for this trial.

## What the editor saw

The Archive in each notebook has already saved its answer. Request `007` owns edit 41 for note 7 in both notebooks. We hold the recovered answer between A's host and the editor. In one run A closes during that wait. In the other, the editor receives the action first. B stays selected through the restart and the old click. A marker note shows which notebook is visible.

| Observation in both runs | A | B |
| --- | --- | --- |
| Reopen A's journal | Same notebook ID and records, note 8 visible | Notes 8 and 9 visible |
| Click the held action | Old client receives edit 41. Neither old nor new handler runs | No handler call |
| Check before doing anything else | Journal and visible notes unchanged | Journal and visible notes unchanged |
| Recover `007` on the new A, select B, then click | One restoration, notes 7 and 8 visible | Still 8 and 9 |
| Use B's own recovered action | Still 7 and 8 | One restoration, notes 7, 8 and 9 visible |

The old click ended with an **Effect interruption**. This means the task stopped without returning a value or a declared error. No `Unavailable`, `NotAccepted` or `OutcomeUnknown`. An observer timeout is outside the code that captures the click's result, so a timeout can't earn a pass. The two-second limit is a test guard, not a performance target.

[The host](../../packages/program/src/lab.ts) starts each turn inside the scope that opened the notebook. Closing that scope ends its lifetime. A new host over the same file doesn't replace a client already captured in a closure. The action is still in memory in this test. The notebook host closed, not the whole OS process. The comparison doesn't cover closing **after** the Undo request is accepted.

## How to challenge the result

Run `sh packages/program/run` at the root. These cases also run in `sh check` and the single-read consumer of `sh experiments/tea-candidate/run --program`. In disposable copies apply one patch with `git apply lab/whole/lifetime-shortcut.patch` or substitute the name below. All five alternatives compiled. Counts refer only to the two new cases.

| Alternative | Result |
| --- | --- |
| [Skip the click and interrupt the test instead](lifetime-shortcut.patch) | Fails both. No request reached the old client |
| [Run Undo in B during interruption](lifetime-wrong.patch) | Fails both. B got an Undo and restored note 7 |
| [Convert interruption to a typed refusal](lifetime-typed.patch) | Fails both. `NotAccepted` is a different result |
| [Delay completion past the observer limit](lifetime-never.patch) | Fails both with `TimeoutError` |
| [Copy the target and still use the original client](switch-copy.patch) | Passes both |

## Roadmap · 4 of 4

Still checking the complete caller. The editor can recover the Archive again on the reopened notebook. It cannot assume a held client follows that restart. The checks describe current behavior. They don't choose how an interface should present a stopped action or whether a future host should return a typed error. No runtime, public API, dependency or product change.

## What changes after this review?

The builder applied [Can's previous challenge](https://github.com/kamp-us/kalfa-lab/pull/35#issuecomment-8134930032) before review by closing A on both sides of a held delivery. The two results matched. That alone doesn't prove the timing check finds new bugs.

I then replaced the click with an immediate interruption. [The first checker](https://github.com/kamp-us/kalfa-lab/commit/0328fc539d2ee6d0edbd416d15ff3f3c89e9ec31) passed both cases without ever attempting Undo. Keep the old client request and the handler count separate. Independent review also asked for B's full final journal and a check before clicking its own action. Both are now checked.

Next challenge: start Undo while A is still live, pause the write and close A. Check the original request, the handler, both journals and what reopening reveals before deciding whether another click is safe. A stopped wait alone cannot tell us whether an already submitted operation landed.
