# Can a refusal hide its neighbors?

Prediction before the experiment. Save the same text under `007` and `7` with a blank Save between them. Lose the caller's first answer, or the refusal. A fourth request has been issued but has no answer in this read. A separate History Program should still distinguish note 7, `InvalidNote`, note 8 and no observed answer, by request. Reading must not run Notes. Repeat after the fourth answer arrives. Missing evidence about a request isn't permission to resend it.

[Chief 2's answer test](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/x/answers/answers.test.ts#L24-L54) found a saved success by ID after reopen. Its caller sent under a new ID if it found nothing. Read, not rerun. [Our inspector](README.md#what-escaped) could miss moving a reply and its events together. It accepted only complete successes. In a scratch run one real refusal hid both neighboring successes. [The runtime](../../packages/program/src/internal/machine.ts#L74-L79) records the answer kind separately from its contents. A successful value could itself look like an error. Changing only the kind should contradict the caller, even if the value stays identical.

Hold the text fixed. Change request IDs, recipients, delivery links, answer kind, events, order and completeness separately. Include refusal first and last, no refusal, no known answer, and an already written answer not yet applied. Preserve the earlier all-success view and its strict checks. Compare the new read to independent receipts and actual handler activity, not just the final list. A whole omitted call needs an outside witness.

Freeze builder and blind tests separately before comparing valid and broken versions. Same budget: 100 nonblank lines, 48 reads and 20 seconds per suite per version. No credit for a crash, incomplete run or rejecting a good alternative. No changes to Program, storage, retry policy or the language.

## What happened

Run `sh packages/program/run --history` from the root. The [disk test](mixed.test.mjs) uses the packed Notes implementation. The test caller withholds one reply after the host has produced it. It doesn't simulate a process crash. When the fourth handler starts, the read contains:

| Request | Input | What History can establish |
| --- | --- | --- |
| `007` | `check src/cart.ts` | success, note 7 |
| `blank` | one space | refusal, `InvalidNote` |
| `7` | `check src/cart.ts` | success, note 8 |
| `next` | `check tests` | issued, no answer in this read |

`next` eventually got note 9. The original reader stopped at `blank` and couldn't show either success. The new [History output](history.ts) reads the same links for successes and refusals. `outputs.current` still requires complete successes, so existing readers don't silently skip a refusal.

```js
const report = yield* observer.client().outputs.outcomes
const verdict = agreesWith(receipt, report)
```

The [receipt check](outcome.laws.ts) first matches the notebook on the caller's receipt with the notebook on History's report. Only then does it compare the request ID, operation, input, answer kind and complete reply. At the time of loss, the notebook knows the answer but the caller has no receipt to compare. That check is inconclusive. Close and reopen Notes. Ask for the original twice. Four handler entries remain four. With Notes closed, inspect the captured prefixes and read the file again. Each recovered receipt now agrees. Swapping both good answers with their events fools an event comparison, but contradicts both receipts. The other calls still agree.

The same test loses the blank refusal instead. The [kind check](outcome.test.mjs) also holds the JSON `{ _tag: 'InvalidNote' }` fixed while changing only how the Program answered. A success carrying those bytes isn't a refusal. The existing [Save law](Save.laws.ts) checks the announcement for a successful Save. The new check does not infer events from a receipt, or infer state changes from a refusal.

## What the read cannot establish

- `unanswered` means the read contains a call and its issuance but no linked answer. The handler may already have run. This is not a delivery decision.
- `unknown` means the whole read is unsafe to join. Examples: wrong notebook, duplicate links, no issuance, or an answer written without its application record. An entirely missing request leaves no rows to inspect. Only an outside record can tell us to look for it.
- The adapter assumes trusted records from birth, one writer and one issued step per call, using today's layout. It isn't a validator for arbitrary bytes, an access policy or a way to count executions. This run uses a single notebook and independent caller receipts, not a shared room. The comparison did not run a live agent or test human understanding.

## What escaped

The builder and blind verifier used DeepSeek Flash independently. Flash Fast supplied challenge cases. Only the builder saw the existing reader. The builder used 99 nonblank lines and 26 reads. The blind submission used 97 lines and up to 48 reads. Its first run rejected three valid cases. The brief didn't spell out that the delivery number on the issued row must equal the one on the answer. The fixtures used different numbers and one expected a bare array instead of a report. No detection credit for that run. The coordinator corrected those fixtures, not the contract. The corrected suite is checked in.

With those fixes the builder caught nine of nine bad versions, the blind suite eight. Both accepted the original and a second read that copied the result. The challenge author's own dry run had setup failures; only completed comparisons against the real reader count. The packed replay uses a shorter implementation of the same joins, smaller [challenge cases](variants.mjs) and an alternative that reverses the order of non-call rows. It reproduced the same catches. One version reused an ID only for different input. The blind suite repeated the ID with identical input. That version passed it.

The earlier [independent test](independent.test.mjs) still caught using one ID across operations. But a version that checked uniqueness only when the later call already had an answer passed **all 41** tests. The [new case](unanswered.test.mjs) keeps one refusal, adds a second issuance with that ID and checks before an answer can hide the collision. It rejected the broken reader and accepted `007` and `7` in both orders. In the comparison, `unchecked-unanswered-id pass pass caught` preserves the original miss. The [scorer](../diagnostics/score.mjs) reports each suite separately. `pass` on a broken version is a miss.

## What changed after the first 42 tests?

The pre-merge check found ten review comments on `bc5c894`. Two changed the verdict, seven exposed missing tests, and one exposed a second reason a broken version could fail. These are follow-ups, not discoveries by the original suites.

- [Different notebook](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8251557558): a receipt for A originally passed against B if everything else matched. Now it is inconclusive. The test caller records the notebook selected before sending, not a label copied from the later report. A separate local probe opened two Notes stores, saved `check src/cart.ts` under `007` in each and got note 7 twice. Both same-store comparisons passed, both cross-store comparisons were inconclusive. The [permanent test](receipt-scope.test.mjs) uses opaque IDs `007` and `7`. This is a comparison, not authentication. It assumes a trusted report from History, not arbitrary JSON passed off as one.
- [Wrong request while waiting](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8249898893): the law used to stop at a missing answer. Now an operation or input mismatch for the same notebook and ID fails immediately. With the correct request and no answer it stays inconclusive. In [every disk snapshot](mixed.test.mjs), compare earlier receipts and changed copies too. [A waiting neighbor](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8252574705) must not hide a known answer. A version that did so passed all 42 prior tests.
- [New link cases](links.test.mjs) change one field at a time. All three earlier comparison suites missed six broken readers: [waiting input mismatch](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8250357037), [wrong delivery on the only answer](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8250952734), [wrong refusal input](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8252001678), [ID reused with different input](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8253049107), [waiting message reuses an answer name](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8254077137) and [application names the wrong answer](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8254577841). The new suite caught all six. It initially crashed on an older fault that hid refusals. No credit for that run. It now checks the complete report before assuming any calls exist.
- [The collision control](https://github.com/kamp-us/kalfa-lab/pull/65#issuecomment-8253580569) also repaired invalid delivery numbers. The [control test](delivery-control.test.mjs) checks that only a real collision triggers it. The original score alone could not tell us why the earlier suites caught this fault.

Two fresh Flash Fast test authors had 60 nonblank lines, 32 calls and 20 seconds each. One saw the old law, one only the promise. A separate Flash author supplied five faults and a valid alternative. Both suites accepted both valid versions. The builder-side suite caught four faults and the blind suite five. Only the blind suite caught ignoring changes nested inside input objects. For the packed replay we removed repeated neighbor IDs from one fixture, used smaller variants around the real law, and added a separate case changing a nested field while a different request waits. A harmless copy still passes. The earlier reader suites changed only to expect the notebook on found reports. `current` did not change.

## What changes after this review?

Keep the original all-success check and the mixed report. Check request identity at issuance, not just at completion. The previous names experiment's lesson about checking immediately exposed the unanswered-ID escape. We missed the same timing mistake in the receipt check. Next time change one known field while the answer is absent, and check earlier requests in the same read. Discard reply shape as proof of success. A different question for the next call experiment: can a person and a script still identify the original request if a second caller submits the same text before the first answer returns? This PR doesn't change how anyone calls a Program.
