# Who gets the Save reply?

This is the earlier live-only attempt. [The next candidate](../packed/README.md) reads the saved reply instead. It settled all six tested storage failures.

Two callers saved `milk`. The first lab adapter returned the right IDs until we removed the shared `active` list. Both notes were still saved, but neither caller got its note. A private change to the disposable Kalfa source fixed that case. **A failed journal write still leaves the caller waiting.**

From the repo root, run `sh experiments/notes-save/run --ownership` with the [baseline prerequisites](../README.md#reproduce) and `patch`. The command first runs the original public comparison. It then tests both reply paths on the same [pinned source](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program). `GAP` and `OPEN` mean the runner reproduced failures. A passing replay does not mean the product supports typed replies.

## What the caller should see

Prediction, Dec 26: the host can hold the return value for each delivery ID and release it after that delivery finishes. Neither a shared list nor a `saved` event should be needed to identify the reply.

| Request order | Caller | Input | Expected answer | Delivery order |
|---|---|---|---|---|
| 1 | Ada | `milk` | note 7 | last |
| 2 | Ben | spaces | `InvalidNote` | second |
| 3 | Ben | `milk` | note 8 | first |

[The check](ownership.ts) registers all three calls before processing them serially. It compares the three delivery IDs, inputs, writes and two saved events with the journal before releasing any answer. Each release must complete only its own call. Returning a copy must work. Swapping the successful values while keeping their addresses must fail the caller check even though the events and stored notes are correct.

## What changed between runs

| What tells the host to answer? | With `active` | [Without `active`](without-active.patch) |
|---|---|---|
| A shared output or an internal refusal | Three correct answers | Only `InvalidNote` |
| [Private step completion](step-result.patch) | Three correct answers | Three correct answers |

The [first adapter](bridge.ts) saved the actual return value, then waited for the matching `shown` notification. [Kalfa emits none](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program/src/internal/process.ts#L569-L580) when there are no outputs. The second adapter took the result from the end of the step instead. In all three runs with complete answers the copied values passed and the swapped values were caught.

## Still open: the write fails

[The journal probe](refuse.ts) threw once before appending the success record. No success was stored. The stream failed. The host held no reply and the caller was still waiting at stream exit. The next check should distinguish this from losing confirmation **after** a write. A missing reply alone cannot tell the caller whether it is safe to try again.

This is one live process using an in-memory journal, test-only hooks and the [existing product binding](../product.ts). The patch does not store replies or handle caller restart. No network, installed app or product checkout is involved in the trials. [The author draft](https://github.com/kamp-us/kalfa-lab/pull/2) simulates a failed commit separately.
