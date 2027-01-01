# Who gets the patch after Checks moves?

**The original waits for A. B can verify a fresh proposal in the meantime.** Both report the same verdict. To tell them apart we read the actual input received by each handler and the calls in each notebook. [Run the tests](recipient.test.mjs) with `sh packages/program/run` using the same setup as [the first flow](README.md).

## Before the run

[The first route](overnight.ts) never names a notebook. [PR 52](https://github.com/kamp-us/kalfa-lab/pull/52) changed the recipient in a [simulated directory](independent.test.mjs) and tried rejecting a [real write](disk.test.mjs) separately. It didn't change the actual Checks notebook while the flow was waiting for Repair. The last review exposed why the distinction matters: no answer could mean the request never reached the handler, or the handler finished and lost contact.

Before testing: keep the same route, comment body, patch and verdict. Use two distinct comment IDs and two real file-backed Checks Programs. Stop after Repair saves the first proposal but before the flow receives it. Give the name to B. The first request should wait, not follow the name. A fresh comment should reach B. Restore A and expect the original proposal there, without a second repair. Reopen again. Predict two repair entries, one verification per notebook, no extra sends. Check both the direct move with fresh input and a reopen on B before that input. An extra lookup could hide a mistake.

[Chief 2's handover](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/replace/test/replace.test.ts#L82-L118) retained an old reading while a fresh scan read again (read, not rerun). [Our lost Archive](../whole/lost.test.ts#L92-L117) showed that even a matching answer on another notebook isn't enough. Here the recipient of a later operation changes before we know which operation to call.

Compare a final count with a per-comment check, as in [the earlier Save experiment](../history/README.md). A swap should keep the count but fail the stronger check. Challenge the route and the observation separately: try following the new name, omitting an observation, repeating work, and changing the actual payload while leaving the request alone. A harmless copy must still pass. Use the same small histories for every version. Keep the original and blind follow-up results separate. If the real flow sends to B or loses the held proposal, keep the failure and address it before recommending a merge. No change to name registration, permissions, automatic retries or GitHub automation.

## Two file-backed notebooks, one name

The [recorder](recipient.mjs) runs the unchanged flow with the recorded comment from PR 51 and a second copy with a different ID. Repair and Checks return fixed test values. No agent performs another repair here. Interrupt the host with an exception after Repair saves its answer, before the flow sees it. Reopen the Programs in the same Node process. Only the journal behind `checks` changes. This is a controlled restart, not a live switch during handler execution.

| Name points to | Input on this open | Which proposal entered Checks? | First / second status |
| --- | --- | --- | --- |
| A | First comment | Neither. Stop after Repair answers. | Interrupted / not sent |
| B | No comment, in one variant only | Neither | Pending / not sent |
| B | Second comment | Second | Pending / done |
| A | None | First | Done / done |
| A, then B | None | Neither again | Done / done |

Each history had two repair entries and two verification entries. Each notebook retained one finding for its own comment. The extra open on B didn't change delivery. The final two opens recorded neither sends nor lookups. If A never returns, the first proposal can stay pending. The result doesn't establish permissions, installed name resolution, or a right for B to take over A's work.

## What distinguishes the recipients?

```js
const delivered = delivery(originalRecipient, originalProposal)
```

[The checks](Delivery.laws.mjs) apply to this one-call-per-notebook case. Compare the notebook at the start of the request with the one that accepted the verification. Match the accepted call ID to the send and the full input to Repair's answer. Separately compare what the handler saw with that answer. [The test](delivery.test.mjs) runs on the observations and their JSON copy. It changes each observation, changes both, and removes each check. A missing handler observation is inconclusive; an empty list after promised delivery contradicts it. A reviewer found that a missing call list hid a known wrong notebook. We reproduced the mistaken `inconclusive`, then checked both directions. A wrong notebook now fails even without the call list, and a wrong recorded patch fails even without the notebook ID.

Both independent test versions caught six broken implementations: following the new name, forgetting the waiting request, sending again instead of looking up, replacing the pinned recipient after a mismatch, changing the sent patch, and changing the handler input while keeping the request intact. Both accepted a version that copied the input. Both rejected 16 altered recordings, including swapping the two handler inputs without changing the counts. A separate control shared a finding between two snapshots. The first tests passed it. The blind follow-up caught it by checking that the snapshots were independent. These are specific examples, not a coverage estimate.
