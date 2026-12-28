# Which notebook gets the click?

[Editor](../../examples/notes/whole/editor.ts) · [Paired histories](switch.test.ts) · [Caller types](types.ts)

The view follows the selected notebook. An Undo action keeps the client and target of the notebook that answered Archive. Repeating the action makes a new request. Recovering a previous click would be a different operation.

```ts
const origin = selected
const target = yield* origin.recover(pending).operations.archive({ id })
return { label: "Undo", run: undo(origin.client(), target) }
```

## Before the run

The editor recovered an Archive action in A. B now has focus. **A held Undo must never substitute B's edit.** For this caller example I expect the action to keep working on A while both notebooks remain open. This follows [Desk's action bound to its message](../desk/README.md) and the [Android Archive example](https://developer.android.com/develop/ui/views/notifications/snackbar/action). Neither decides whether an application should keep showing the action across a switch. A refusal is different from a wrong restoration.

I read [Chief 2's held-button test](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-week/week.test.ts#L255-L281) and the [control](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-week/results/button-control.txt) and [changed-layout result](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-week/results/button-inplace.txt), not reruns. That old Save action still worked after an ordinary restart but was refused after a layout change. Here the action is Archive Undo. Both notebooks can accept it. [The previous trial](lost.md) checked the notebook at lookup. It did not switch after a successful lookup.

Reuse the real lost-acknowledgement setup in both notebooks. Give them identical notes and local edit IDs. Recover each action in its own notebook. Switch before using it. Reverse the order. If both actions follow focus instead, I expect the same replies and the same final lists, but the wrong first restoration. Observe both journals and both active lists immediately, plus actual Undo handler entries. Test a repeated click while the other target still works. The previous review caught a fallback hidden by an existing answer, so include a missing or consumed target as well as the collision. Test a wrong binding and a valid alternative. This is a live caller test, not a serialized button or a new Program identity API.

## Before the follow-up: switching during the wait

[Can pointed out](https://github.com/kamp-us/kalfa-lab/pull/35#issuecomment-8134930032) that an editor could look up A's target correctly, then check the selection when the answer arrives. I expect the first five cases to miss it. I read [Chief 2's held scan](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-week/week.test.ts#L53-L72), not a rerun. That delayed a scan, not an Archive reply. Hold the actual recovered target before returning it to the editor. Select B and verify B's distinct view while A waits. Release A, use the action, inspect both notebooks. A must restore 7. B must receive no Undo.

## Both answers can be right when both clicks went to the wrong notebook

Run `sh packages/program/run` from the root. The [lost-acknowledgement child](lost.ts) saves two identically named notes in each notebook, then loses the acknowledgement for request `007`. Each notebook reopens from its own file journal before the editor recovers its action. The two actions below are separate, not retries of one click.

| Selection and action | Bound to the original notebook: A / B | Bound to the selection: A / B |
| --- | --- | --- |
| Each has archived 7, edit 41 | 8 / 8 | 8 / 8 |
| View B, use A's Undo | 7, 8 / 8 | 8 / 7, 8 |
| Repeat A's action | `Unavailable`, unchanged | `Unavailable`, unchanged |
| View A, use B's Undo | 7, 8 / 7, 8 | 7, 8 / 7, 8 |

Both successful replies describe note 7 with exactly the same text. Both end with all notes visible. The intermediate check rejects [following the selection](switch-focus.patch) in both orders. An additional pair gives B an earlier Archive and Undo so B's pending action is edit 42 for note 8. A shared latest target now fails, even with the right notebook. The fifth case selects B **before** asking about A's request. It must get the same `OutcomeUnknown` while that ID is absent in B and after an identical Archive exists there. The observer checks both notebooks, including handler entries independently of stored events.

The sixth case [stops the actual answer on its way back](switch.test.ts#L147-L191). A has answered with edit 41. B also has edit 41, plus a marker note. The editor sees that marker while recovery is still waiting. After releasing the answer, clicking restores only A. The selected view still shows B. No timer decides when to switch.

## Roadmap · 4 of 4

The complete Notes example gains an editor. The Program runtime doesn't change. This is a proposed caller policy for two live notebooks with one writer each. No rendered UI, serialized action, migration or general protection against deliberately pairing a bare target with the wrong client. No policy for how long to keep showing a button.

## What changes after this review?

The [first two tests](https://github.com/kamp-us/kalfa-lab/commit/33839cf7d81df7535deff77e9a488a1018d858dd) caught the first wrong restoration. I found they accepted a constant 41. Independent review flagged the hidden resubmission and asked for distinct IDs across the two notebooks. I confirmed both resubmission and a shared latest target passed the first two tests. The previous trial's missing-request check did not transfer automatically. Carry both the absent and matching request into the next caller test.

Can caught the gap between lookup and delivery after both the builder and independent reviewer had accepted the first five cases. I reproduced it: [choosing the client after the wait](switch-late.patch) passed all five on [the earlier revision](https://github.com/kamp-us/kalfa-lab/commit/744d4fa5f0e77a10761991642e6ce2618740152b). Only the new case caught it. Keep separate checks for switches before, during and after recovery. For the next change, identify which values the caller must keep across a wait, then change those values before releasing the answer.

Apply one control per disposable copy, for example `git apply lab/whole/switch-focus.patch`, then run `sh packages/program/run`.

| Alternative | Six switch cases |
| --- | --- |
| [Follow selection](switch-focus.patch) | Five failures |
| [Choose the client after the wait](switch-late.patch) | One failure, only the held reply |
| [Try the other notebook on stale refusal, discard its answer](switch-stale.patch) | Four failures, even though the caller still gets `Unavailable` |
| [Always use 41](switch-constant.patch) or [keep one latest target](switch-shared.patch) | Two failures each, only the 41/42 pair |
| [Submit from the editor with a fixed request ID](switch-submit.patch) | TS2554, not runtime evidence. The editor only sees `client()` |
| [Supply an adapter that submits instead of looking up](switch-fallback.patch) | Compiles. The early-switch test fails on the missing request |
| [Copy the target and use the original client at click time](switch-copy.patch) | All six pass |

Next, close A after recovering its action. Reopen A while B is selected. Does the old action refuse or restore A? Check B's handler entries and journal even if the click reports failure. Not tested here.
