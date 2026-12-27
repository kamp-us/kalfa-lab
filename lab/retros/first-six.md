# What can we delegate after six reviews?

Keep the agent responsible for preparing the merge, running the checks and verifying what landed. Keep a separate reviewer. Keep the owner’s decision on behavior and permission to merge. The agent got the right files onto `main` six times. Twice in the last two reviews, a reviewer still found a way for a bad result to look good.

This is the first run of [the Lab retro skill](../../.agents/skills/retro/SKILL.md), covering the six merges through [the Search merge](https://github.com/kamp-us/kalfa-lab/commit/fefafd21c4ccf475bf4951b5c5431a708946e36f). The changes below are proposals, not new merge rules.

## 1. Check whether the usual commands actually catch the last mistake

I removed one comparison from [Save replay](https://github.com/kamp-us/kalfa-lab/blob/fefafd21c4ccf475bf4951b5c5431a708946e36f/lab/save/run.ts#L39-L47) in a disposable copy. The altered checker still verified the step number, but forgot which trial produced the answer.

| Local check | Unchanged main | Missing trial check |
| --- | --- | --- |
| `sh packages/program/run` | 27 passed | 27 passed |
| `sh lab/run` | Save controls and 18 Search tests passed | Same |
| `node --test lab/save/replay.test.mjs` | Passed | Failed: a swap invented a discovery |

Both commands named in [the contributor instructions](https://github.com/kamp-us/kalfa-lab/blob/fefafd21c4ccf475bf4951b5c5431a708946e36f/AGENTS.md#challenge-each-program-change) passed. The [separate replay test](../save/replay.test.mjs) exchanged recordings with identical calls. The handwritten score rose from 0/3 to 1/3 unseen faults without another Save. We ran this test manually before merging. The next agent could follow the instructions and miss it.

**First change to try:** give the reviewer one local command that runs all three checks. Use a parent command: the replay test itself launches `lab/run`. Adding it unconditionally inside that runner would start it again. The separate test cost about five seconds on the unchanged copy with cached dependencies. Confidence: high. Accept the change when that one command passes on main and fails on this exact omission. No CI or hooks changed.

## 2. Try the same mistake on a different path before independent review

[The Save reviewer](https://github.com/kamp-us/kalfa-lab/pull/5) caught the checker dropping whether an operation succeeded. Does the same problem matter elsewhere? I tested [the offline grader in draft PR 8](https://github.com/kamp-us/kalfa-lab/blob/e2fd36e7b9eddc39e84855d2507c844584e96d08/lab/eval/grade.ts#L39-L55) separately. It predates the Save fix and is not one of the six merges.

In a disposable build, Save wrote each note but returned it as an error for numeric request IDs. The ordinary `007` test failed. The grader accepted the broken reference and awarded the same three detections as on the unchanged build. It checked the note but lost the difference between a return and a failure. No models ran.

**Next test:** require the grader to stop before scoring that broken reference. Keep the unchanged result and a legitimate typed refusal as controls. Confidence: high for this case. The cost is checking one more part of each reply, not building another grader.

For the next new feature, Undo, prepare a button for edit 41, make edit 42, then press the old button. Check which edit was targeted and what changed. A count of one undo cannot distinguish the two. Record whether the builder catches a deliberately wrong target before the reviewer sees it. This is a proposed challenge, not a new product decision.

## 3. Use the owner's time for choices the checks can't make

| Review | What changed the outcome |
| --- | --- |
| [1. Save replies](https://github.com/kamp-us/kalfa-lab/pull/1) | Review found the test held a refusal but never delivered it. The builder released it and checked the actual waiting caller. |
| [2. Author API](https://github.com/kamp-us/kalfa-lab/pull/2) | Review separated what the simulated types proved from what the packed package proved. The owner chose ordinary handlers and an inferred client, not the temporary runtime. |
| [3. Standalone package](https://github.com/kamp-us/kalfa-lab/pull/3) | Review exposed a queued Save changing from milk to rice and a missed conflict. The builder reproduced both. The [queue test](../../packages/program/test/consumer.test.ts#L207-L231) also keeps work alive before admission. That policy remains open. |
| [4. Initializers](https://github.com/kamp-us/kalfa-lab/pull/4) | A replacement could skip a prior import policy. I proposed protecting the original plan before giving the owner the review card. The owner corrected the scope: authors decide when to migrate. Kalfa verifies its own guarantees. |
| [5. Save checks](https://github.com/kamp-us/kalfa-lab/pull/5) | I tested swapped recordings before review. The reviewer still found the lost success or failure distinction. |
| [6. Search](https://github.com/kamp-us/kalfa-lab/pull/6) | I tested identical lists sent to the wrong reader. The reviewer caught a swapped batch between notebooks. The owner spotted that `find` sounded like one result. The new example shows two matches out of three notes. |

**Keep the card, change the opening.** Show a caller example where two interpretations give different answers. Say which choice belongs to the owner before suggesting machinery. Confidence: medium. This still costs a conversation. Track avoidable corrections separately from useful design decisions. A reminder to show the card is avoidable. Choosing what `search` means is the point of the card.

## How to repeat the two challenges

Use Node 26 and pnpm 12. Export each pinned revision into a separate empty directory with `git archive <revision> | tar -x -C <directory>`. Run the original first, then repeat after changing only the indicated line in the disposable copy.

1. At `fefafd2`, replace `entry?.trial === key && entry.step === index + 1` with `entry?.step === index + 1` in `lab/save/run.ts`. Run the three commands in the table above.
2. At `e2fd36e`, save this input as `plan.json` at the root of the copy. In `packages/program/src/lab.ts`, replace `return answer.ok ? value : yield* Effect.fail(value)` with `return answer.ok && !/^\d+$/.test(id) ? value : yield* Effect.fail(value)`. Compare `sh packages/program/run` and `sh lab/run eval plan.json` before and after. The grader reports `gated`, `swapped` and `latest` on both. The package goes from 20 passing tests to 19 passing and one failing.

```json
{"events":false,"outputs":false,"calls":[["007","milk"],["7","milk"],["007","milk"]],"expect":[{"id":7,"text":"milk"},{"id":8,"text":"milk"},{"id":7,"text":"milk"}]}
```

To check the merge results from a checkout with full history, run this separately. It compares each merge with what Git produces from the same two parents. The count shows how many files differ from the PR branch alone. This check cannot tell you whether anyone reviewed those files.

```sh
for merge in $(git rev-list --merges --first-parent -n 6 fefafd2); do
  tree=$(git merge-tree --write-tree "$merge^1" "$merge^2") || exit 1
  test "$tree" = "$(git rev-parse "$merge^{tree}")" || exit 1
  printf '%s: ' "$merge"
  git diff --name-only "$merge^2" "$merge" | wc -l
done
```

## What six merges don't prove

I checked the six PR histories, session decisions, local reviews and test logs. For each merge I compared the tracked files with the reviewed result and recomputed the merge from its two parents. All six matched. Five merged trees differed from the PR branch alone because earlier reviews had changed `main`. Testing the combined result matters.

GitHub reported no checks or formal approvals on the six PRs. The checkout had no executable pre-commit hook. Reviewers read the changes; the builder ran the tests. This establishes local practice, not enforcement. The branches overlapped, so the same mistake in two drafts doesn't prove someone ignored advice. We did not measure human attention or run a comparable set without review. We cannot say how much time the cards saved or whether unattended merges would have been safe.
