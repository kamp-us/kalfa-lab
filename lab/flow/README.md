# Could I go to sleep after opening a PR?

Not yet. We ran one real review comment through three Programs locally. The flow recovered the patch after a process exit without requesting a second repair. The coordinator, not the flow, started the agents and carried files between their workspaces. No GitHub writes, live monitoring, automatic merge or unattended spending.

[Can's comment](https://github.com/kamp-us/kalfa-lab/pull/51#issuecomment-8173916972) said that Save's input check ignored extra fields. The repair agent reproduced the problem and also found it in the reply and event. The independent verifier caught all three. Both saw the original feedback, including Can's suggested comparator. Neither received the later fix. The coordinator knew it. [Prediction and earlier restart case](prediction.md).

## What the author wrote

The [test host](host.ts) supplies three [native Programs](overnight.ts) in a room in memory. [overnight.fab](overnight.fab) chooses which to import, which instances to start and where to send the proposal:

```fab
from . use feedback, repair, checks

feedback as pr
repair as repair
checks as verifier

on @pr#commented (
  -> @repair:propose
  -> @verifier:verify

  on NeedsDecision -> @pr:flag
)
```

Feedback emits the comment. Repair returns a patch tied to that comment and revision. Checks receives that private reply and records its finding. If Repair needs a decision, Feedback flags the original comment and reason instead. A failed verification is a finding, not permission to merge. The author doesn't write restart logic.

The check runs before opening the Programs. It rejects a missing error destination and a proposal sent to an operation expecting a comment. It accepts only schemas borrowed by reference, one tagged error and two terminal operations with no declared errors. Even two separately created schemas with identical fields fail this small check. That is a fixture limit, not a proposed compatibility rule.

`from .` looks in the script's own room. Importing `checks` doesn't start it. Try adding `checks as backup` below `checks as verifier`, then change the call to `@backup:verify`. Run `sh packages/program/run --overnight` on the original example to replay the recorded review. The [startup tests](startup-builder.test.mjs) inspect both notebooks because the verdict alone can't tell you who got the patch.

The host reads setup with the [existing reader](../../packages/fabsh/src/internal/read.ts) and passes only the handler to the [route parser](../../packages/fabsh/src/internal/route.ts). The [compiler](compile.ts) resolves `NeedsDecision` to the first call's declared error class and builds the [same route the replay used to spell out in TypeScript](flow.ts). The two calls and the handler are required. Write a space before `(`. Use parentheses around a multiline error handler, too. Only explicit local imports and named, argument-free starts work here. No installed loader, mappings or extra steps. A job keeps a copy of its path and source on disk. To recover, use the original file, path and native implementations. Even a comment edit needs a fresh job. [Startup checks and limits](startup.md) · [Earlier route checks](route.md).

## First run with fresh agents

1. Feed the [comment](comment.json) through the source Program. The coordinator gives the Repair handler's input and the public Save contract to two fresh agents separately. Only the repair agent receives the [old code](https://github.com/kamp-us/kalfa-lab/tree/b95e005e71bc676b0a0b90bd4faf31f7831fa117/lab/history). The other writes executable checks. Freeze each submission before sharing. Give the verifier one more blind pass to vary another field.
2. Return the [repair](replay/repair.patch) to the waiting handler. Exit the process after the host returns success, before the flow gets the answer. Reopen. The caller looks up the original request. Compare the complete comment and patch at the Checks handler with the original handoff. Apply the received patch to a disposable copy of the reviewed revision.
3. The original 23 history tests passed on the broken revision. Five of the first 11 independent tests failed there. After the patch, strict TypeScript and 43 tests passed: 23 existing, six from Repair, 14 independent. The scratch consumer initially lacked the package's module setting; restoring `type: module` fixed TS1309 before this check. The changed comparisons matched the eventual fix. Only an explanatory comment differed in the law file.
4. Return that finding to Checks. Reopen again. The same finding remains. The recorded handler entries show one repair and one verification for this comment.

The separate flow tests also put a fresh occurrence between a lost answer and its lookup. The process-exit replay below finishes the first comment before starting the second.

The coordinator also ran the submitted tests on a valid copying alternative and broken copies. Fixing just the input still failed four independent tests. Restoring the old comparison in any one of the three places failed at least one. The repair tests and first verifier both missed a version that ignored the operation name. The blind follow-up caught it.

## Replay without agents

Run `sh packages/program/run --overnight` from the root with Node 26, pnpm 12 and `patch`. You'll see the first comment's verdict and the second comment's reason for stopping. The full `sh check` includes this replay. This is a recording of one task, not another measurement of agent performance. The packaged test uses the [old law](replay/Save.laws.fixture.ts), the frozen patch and the [repair](replay/repair.test.mjs) and [review](replay/review.test.mjs) tests. It reproduces failures before applying the patch in a disposable directory and checks all 20 cases afterward. The other 23 historical tests are not part of that nested replay.

[Restart test](overnight.test.mjs): stop after Repair, then after Checks, then repeat the comment. A second, deliberately unsupported revision exercises the error route. Stop after that refusal too. The flag must contain the second comment, and the first finding must stay unchanged. The assertions compare actual handler inputs, requests, lookups and persistent results separately. The first nested test attempt inherited the outer Node test runner's environment and failed; the replay now starts a separate runner.

[Independent flow tests](independent.test.mjs) used a separate builder and verifier. Seven initial tests caught 10 of 13 deliberate mistakes. Four more blind tests caught two others: using the success operation on the error path and reopening completed work when a recipient moves. Both missed accepting an untagged error schema if every endpoint agreed on it. A [separate regression](guard.test.mjs) caught that case. Both suites accepted the original and a version copying the first input. These are local controls, not a coverage estimate.

## What if Repair never accepted the request?

[Can noticed](https://github.com/kamp-us/kalfa-lab/pull/52#issuecomment-8178157226) that the first version treated `NotAccepted` like a lost answer. We refused the write before the request reached Repair. The journal had no call and the handler ran zero times. Reopening looked for an answer that could never arrive. The same mistake affected Checks. Its stopped host also threw when we tried to read findings.

| What the host told the flow | What the next run does |
| --- | --- |
| It never accepted the send (`NotAccepted`) | Send the same request to the original recipient once. |
| It might have accepted it | Look it up. A missing answer never permits a resend. |
| Repair answered `NeedsDecision` | Pass that answer to Feedback. Don't retry Repair. |

The flow saves permission for a later send only after explicit non-acceptance. It clears that permission **before** trying again. If that attempt is interrupted, the next run can only look up the request. There is no automatic retry loop. If Checks stops, the finding list is unavailable until reopen, not an empty list.

The [file tests](disk.test.mjs) compare a rejected input with a lost acknowledgement after a saved answer for Repair, Checks and Feedback's flag. They observe attempts separately from accepted request IDs, handler inputs and final findings or flags. A reviewer found one more case: Checks can return success from disk but refuse to read current findings after losing confirmation that the result took effect. The test now checks that the call stays done and the finding becomes readable on reopen, with no new request. The test adapter recognizes the current host's exact error message for this condition. The [independent tests](admission.test.mjs) caught five of seven deliberately broken versions at first. The blind follow-up caught clearing permission too late and losing the original flag recipient. Both sets accepted a version that copied the checkpoint before writing it.

[Chief 2's earlier caller](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/x/answers/answers.test.ts#L24-L54) checked for a saved answer and used a new ID when it found none (read, not rerun). The [Lab host](../../packages/program/test/failures.ts) distinguishes a rejected input from an unknown answer. This experiment uses that distinction to retry the **same ID**, without treating an absent answer as a rejection.

## What if another Checks takes the name?

[Two notebooks, one name](recipient.md): a fresh proposal reaches the replacement while a saved proposal waits for the original. The two verification results look alike, so the test also reads each notebook's accepted calls and actual handler inputs.

## Where this stops

One writer, one fixed route, trusted local inputs and short file journals. The adapter reads recipient IDs and applied events from the current journal layout. It treats a comment ID as immutable; comment edits and moving PR heads are outside the replay. It doesn't authenticate a source, fetch code, or run arbitrary patches from feedback.

The flow saves request IDs and recipients before sending. A crash just before sending can leave the lookup pending forever. A handler interrupted before saving its answer may run again. A single saved answer does not establish exactly-once external work. The next case worth trying is a second comment arriving while the first patch is under review, on a newer PR revision.
