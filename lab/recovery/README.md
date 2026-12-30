# Can Repair recover a paid job without paying twice?

Only if the provider remembers the job, or we stop rather than try again. A caller that never resends isn't enough: the [Save restart](../../packages/program/test/restart.ts) already showed that a handler can run twice before its answer is saved. A disposable Overnight run recorded two simulated starts before the first lookup. Here we interrupt [Repair](../flow/overnight.ts) directly and count the jobs at a separate simulated provider.

Run `sh packages/program/run` from the root. It packs Program and runs this experiment alongside the other checks. No network service, paid work or live agent. [Child process](child.ts) · [process checks](restart.test.mjs) · [three strategies](recover.ts) · [checks for a paid job](rules.mjs).

## One request, three choices

The caller submits comment 41 once. The child opens a real Repair notebook, calls the local experiment from `prepare` and exits at a chosen point. Another Node process opens the same notebook. The Program can restart an unfinished handler during open, before the caller gets to look up 41. A final restart checks that the result stays put. We read the Program journal separately from the handler trace, attempts, jobs, simulated charges and caller replies.

- **Repeatable:** read again if the Tool answer was not saved. A later read can return a different patch. This is only for work where that is acceptable.
- **Keyed:** send a stable key for this notebook and request. Our simulated provider keeps the first answer per key, including refusal. Identical input on a different request is a new job.
- **Manual:** save a claim before invoking the provider. If that claim has no answer, return `unknown` from the helper on every reopen. The child logs this and exits 22, leaving Repair unanswered. No invented `NeedsDecision`, no second job. No approval UI or resolution path here.

| Stop on the first attempt | Repeatable | Keyed | Manual |
| --- | --- | --- | --- |
| Before recording intent | Read on restart | Start on restart | Start on restart |
| Just after recording intent or just before the call | Read on restart | Start on restart | Wait, even though no job ran |
| Provider accepted, or returned but Tool answer not saved | Read twice | Two calls, one job | Wait, one job |
| Tool answer saved, Program answer not yet saved | Reuse answer | Reuse answer | Reuse answer |

**Interrupt recovery too.** Exit after the service accepts a job. Reopen and exit after the service returns. Reopen twice more. A cooperating provider sees three calls and one $20 job. With the same patch generator but a provider that ignores the key, three calls start three jobs ($60). Both finish with one Program answer. A third run checks that a saved refusal still comes back as `NeedsDecision`, not a plain object.

## Scope

This is a fixture, not an operation API. [Product Decision 52](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/.kalfa/decisions/0052-outside-work-is-a-tool.md) supplies the idea of a stable Tool key. The [older service experiment](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/authority/kalfa/recovery.test.ts) counted service requests separately from stored results (read, not rerun). The [Lab Tool](../tool/README.md) is still limited to creation. We use the packed Lab Program unchanged, its pinned tea version, a separate local record and just one synchronous Tool use per request. The child reads the notebook ID from the test journal and deliberately uses the comment ID as the request ID. Ordinary handlers don't get that information for free.

Trusted short ASCII identifiers and synthetic inputs only. Claims retain the revision and body. One writer, files on one local disk, no corruption or physical power loss. The provider records acceptance and result together. We don't test a real service, work still running remotely, partial provider writes, expired keys, or two providers sharing a key. No change to caller retries, spending controls, fabsh or [the pre-delivery gap](https://github.com/kamp-us/kalfa-lab/issues/56).

## What changes after this review?

The [builder](builder.test.mjs) and [blind verifier](blind.test.mjs) wrote separate checks before seeing each other's work. Both had six tests and 60 invocations available. They used 60 and 59 calls. A [blind second pass](follow.test.mjs) used 11 more. These tests throw at the boundaries; the separate child tests actually exit. We froze each submission and compared disposable copies, including a forwarding wrapper and a copy of ordinary values. All accepted both. Our first scorer mistook nested assertion messages for extra failures. We checked the original reports and counted one top-level assertion per failing test, with unexpected exceptions recorded separately.

Both original suites caught eight independent faults: merging numeric IDs, ignoring changed revisions, omitting notebook identity, changing keys on retry, skipping the retry hook, treating uncertainty as refusal, losing a refusal reason and sending a key on repeatable work. Both also caught a changed body and forgetting a manual hold. Only the blind suite caught merging keys that differ by case. Only the builder caught a changed third key initially; the blind second pass caught it too. These 12 planted mistakes are not a general safety guarantee.

A final reviewer found two gaps. The reply trace lost the distinction between success and refusal. We now check both the caller's result tag and the notebook's answer tag. A deliberately mislabeled refusal failed. The reviewer also asked whether two notebooks could share one provider. We tried a thirteenth fault: number keys from zero in each directory. The builder, blind verifier and follow-up all missed it. The [shared-provider test](shared.test.mjs) stops A, completes B, then reopens A and B. A local counter gave B the patch paid for by A. This is a planted fault, not a failure observed in the implementation.

Keep the provider's job count and change just one provider behavior while the sender stays fixed. Drop the assumption that one saved reply proves one charge. The next question is what to do when the provider can forget a key before Repair wakes up.
