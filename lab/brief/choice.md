# What can I do when the notebook check can't tell?

```fabsh
desk with { book: @mine } as one
desk with { book: @other } as two
```

These are the [existing caller examples](README.md), not syntax implemented here. A script author wants to know which choice needs attention, why, and what they can actually do next. Testing a message means trying the action it suggests. Don't start either job merely to explain a choice.

## Before testing

[Chief 2's original refusal](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-replace/library.test.ts#L133-L144) suggested a migration the caller had nowhere to supply. Read, not rerun. [Last time](positive.md), two choices were left at `unknown`: a valid rebuilt integer and a bounded number that admits `8.5`. A manual launch showed the missed opportunity. [The read comparison](policy.md) showed a late refusal was possible. Neither gave the script author a usable choice.

Compare a single “can't verify” message with one that names the job, role, provider, output and reason. Keep just two already resolved selections in the test, not a shell or a resolver. Try these proposed actions: choose a known compatible output, or, only if no mismatch is known, explicitly check every fresh list for this selection. Don't treat an unknown match as a proven mismatch or turn a check into a global override. No policy, parser, public API or syntax adoption.

Prediction: a concrete counterexample can rule out one offer without reading it. `8.5` cannot settle the other offer. An unrecognized reader may work or may return a different fraction later. Exercise both. Stop without setup by default. Try the proposed action on just one selection. Change which job and provider were selected. Check actual setup, provider visits, delivered lists, fresh replies, replay after repair and reports. A stale choice must not quietly target the other job. Ask a reviewer for a plausible mistake and valid alternative. This measures whether a suggested correction works, not human comprehension.

## What the author would see

One generic refusal, `Can't verify integer IDs.`, gave the same answer for both lines. Here is the proposed wording from the [test](choice.test.ts), not actual shell output:

```text
one.book ← @mine.active: Can't verify integer IDs. Choose another notebook or check each read. A bad list will fail the review.
two.book ← @other.active: Brief needs integer IDs. This output allows 8.5. Choose another notebook.
```

The second line describes a value the declaration **allows**. It doesn't claim to have seen an actual note. The test uses the [previous narrow integer check](positive.md) and a single counterexample, `8.5`. It never uses a successful sample as proof. `@personal` has the recognized integer check. `@mine` either builds the integer check separately or allows integers plus `8.25`. The same unknown message is appropriate in both cases.

## Can I act on that advice?

An independent reviewer suggested swapping the providers between jobs. The test starts neither while checking. After the swap, `one` has the mismatch. `two` has the unknown. Try the two corrections separately:

| Correction | First → second → repeat after repair → fresh |
| --- | --- |
| Replace the mismatch on `one` with `@personal` | `[7] → [7] → [7] → [9]` |
| Replace the unknown on `two` with `@personal` | `[7] → [7] → [7] → [9]` |
| Choose checks for `two` with the independently built integer reader | `[7] → [7] → [7] → [9]` |
| Choose checks for `two` with the reader that returns `8.25` | `[7] → refused → refused → [9]` |

Run all four again with the job names exchanged. The fractional ID is on an unrelated row. A refused review returns `Unavailable`, delivers no list to Brief and emits no report. Repeating that request after repair doesn't read again. Each launch in the table gets four calls and three reads. Setup and provider observations come from the actual implementations, not the printed names. These test books share a controlled list of inputs. This isn't a test of independent storage.

The test accepts an explicit choice only for the exact question it just presented. It uses the same in-memory object, so rebuilding even an unchanged question requires a new choice. That's deliberately conservative, not a proposed identity or persistence mechanism. The two jobs are checked separately, not started as an atomic script. No terminal, parser, shared room, installation or user study.

## What changes after this review?

The [first six cases](https://github.com/kamp-us/kalfa-lab/blob/2c6241c93aa8cbd196d7f5f9d6c19f4dc42536bd/lab/brief/choice.test.ts) caught reusing a choice by notebook name but all passed when we reused it by job name. Why? After swapping, that job had a known mismatch. It couldn't start anyway.

Keep the same job, same `@mine` label and same message, but substitute another reader. Now the job-only shortcut failed all six. So did matching only the message or the provider name. In another disposable copy we printed `@personal` but started the previous provider. Both switch cases failed on the actual setup before any list was read.

An independent code reviewer caught a second gap. The [revised six cases](https://github.com/kamp-us/kalfa-lab/blob/629796f874faceac1c3497315902a7b33b8db1f2/lab/brief/choice.test.ts#L87-L112) tried stale choices only before a successful launch. We deliberately let one accepted check enable all future unknown selections. All six passed. Now try an unrelated unknown after the first successful review, without opting in. The shortcut started another job in all four checked histories. Both switch options still worked in either order. We also check setup, reads and deliveries immediately after each refused attempt.

Can spotted two gaps after that change. The [eight cases](https://github.com/kamp-us/kalfa-lab/blob/81f4b2ef73a2f317b9953821450bce5e93d676fc/lab/brief/choice.test.ts#L137-L145) tried only unknown selections on the other job. In separate disposable copies we [remembered the opt-in by job](https://github.com/kamp-us/kalfa-lab/pull/45#issuecomment-8161431271) and [allowed known mismatches after an opt-in](https://github.com/kamp-us/kalfa-lab/pull/45#issuecomment-8161488544). Both mistakes passed all eight.

After the first successful review, try the same three choices without opting in on **each** job: a new `@guest`, a different notebook under `@mine`, and the known mismatch `@other`. Now each mistake fails all four opt-in histories. The four switch histories still pass: switching never opted in.

### After the same notebook was missed: prediction

[Can noticed](https://github.com/kamp-us/kalfa-lab/pull/45#issuecomment-8161594357) that all later selections used different notebook setups. A shortcut remembering the successful setup should escape. So should remembering the exact earlier question, or the job together with the notebook setup. Change jobs and names while keeping the setup. Then change the setup while keeping the declaration. We don't change the declaration under an existing setup. Try the same question without opting in again. None should start. A fresh explicit choice must still work. This is the existing test's rule for one launch, not a decision about future scripts.

### What escaped

All three shortcuts passed the [previous eight cases](https://github.com/kamp-us/kalfa-lab/blob/b14210c1d714baf1ac3d4e6861b2957360a29fa8/lab/brief/choice.test.ts#L137-L152). Reusing the exact same setup on the other job now catches the first. Trying the same question again without an explicit choice catches the other two. Each shortcut fails all four opt-in histories and leaves the four switch histories alone.

The test also asks again with the same selections, tries an alias and a replacement with the same declaration, and tries the old choice against a different question. A separate launch with an explicit choice for the original job still works. It gets its own journal and reads note 10 rather than replaying note 9 for the same request name. This doesn't prove that a choice survives restart or that an explicit action can only be used once.

The [review rule](../../AGENTS.md#own-the-gaps-in-the-check) now makes the builder responsible for finding related mistakes without waiting for another reviewer to name them. This is one application of the rule, not evidence it generalizes.

Run `sh packages/program/run` or `sh check` with Node 26 and pnpm 12. Phase 2, step 2 of 9. Keep the two reasons separate and try every offered correction. Drop the generic message and any assumption that the words identify a selection. The caller decision is still open: should an unknown match offer a checked read at all? No new flag, syntax or API.
