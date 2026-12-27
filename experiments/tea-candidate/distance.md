# How much does the gap between saving and applying an answer matter?

## Before the run

[PR 22](https://github.com/kamp-us/kalfa-lab/pull/22) queued unrelated updates between saving `milk` and applying it. That also put a checkpoint for each update between applying `milk` and applying `bread`. The proposed fix recovered both answers. Did the journal return more entries because the first answer was far from its application, because many checkpoints followed it, or both?

Add a third schedule. After saving `milk`, restart just long enough to apply it and look it up, then exit before saving anything else. Inspect the journal there. Queue the same 0, 32 or 512 updates as before, restart to apply them and save `bread`. Compare the **restart after saving `bread`** across schedules, not the ordinal number of the restart. The extra process is deliberate. All cases use a fresh process at the measured point, the same pinned tea candidate and a checkpoint on every application.

Tea promises to keep the original answers while the delivery is unfinished. The rest is a prediction about [this implementation](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/internal/persistence/durable-log/answer-history.ts#L90-L166). I expect two extra entries per later checkpoint, plus roughly one per update separating the first answer from its application. If the shorter gap alone brings the count back to 13, that explanation fails. Check the actual positions returned. These numbers are not a proposed budget or a claim about latency.

[Can caught an unchecked zero-update comparison](https://github.com/kamp-us/kalfa-lab/pull/22#issuecomment-8131056051). Require all three to agree at zero at the measured point. Check the extra restart separately: a correct final answer cannot tell us that it occurred. Try skipping that restart at zero, moving an update across the boundary, duplicating a returned entry and copying the answers unchanged.

## What the journal returned after `bread` was saved

Run `sh experiments/tea-candidate/run` from the Lab root. [Build instructions](README.md#replay) · [History test](history.ts) · [Earlier comparison](pending.md). Each cell counts entries returned to tea before the handler resumed, including repeats. This uses a checkpoint on every application, not the default interval.

| When the updates happened | 0 updates | 32 updates | 512 updates |
| --- | ---: | ---: | ---: |
| Before the command | 13 | 13 | 13 |
| After applying `milk`, before saving `bread` | 13 | 77 | 1,037 |
| Queued after saving `milk`, before applying it | 13 | 109 | 1,549 |

All nine histories recovered `milk` and `bread`. Part 3 was absent. Trying to save `replacement` under part 1 left `milk` intact. There was one confirmation, and reopening returned three entries without running the handler. The resumed handlers needed no additional journal entries for their own checks or saves.

With 512 updates, the journal returned 7, 520 and 1,031 distinct positions respectively. In the new middle case the first answer is at position 4 and its application at 5. The journal returned positions 1–5 and 517–1,031, skipping all but the last queued update message. With the queue between saving and applying `milk`, its application moves to position 517 and all positions come back. The number of later update checkpoints is identical.

The counts match the prediction at both nonzero lengths. With `milk` next to its application, 512 subsequent checkpoints still added 1,024 entries compared with earlier work. Separating the first answer from its application added another 512. That matches [two entries per checkpoint link](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/internal/persistence/durable-log/answer-history.ts#L90-L134) and [a separate search back to the message](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/internal/persistence/durable-log/answer-history.ts#L136-L166). The search reads in pages of four. Both 32 and 512 divide evenly into pages. Don't extrapolate a formula for arbitrary lengths.

### This is not a cheaper way to restart

The middle case needs an extra process to apply `milk` and exit. That process received three entries. The next restart, before saving `bread`, received 5, 106 or 1,546 entries respectively at 0, 32 or 512 updates. The corresponding counts for the queue before applying `milk` were 3, 35 and 515. The middle case used fewer entries **after** `bread`, but more in the preceding restart. This is a way to separate the two distances, not a proposed optimization. We haven't measured disk traffic, elapsed time or a real workload.

## What changes after this review?

The first draft reproduced the exact gap Can pointed out last time. I ran the planned controls before review. Skipping the extra restart with zero updates passed: the final log looked the same. Returning one position twice also passed, despite 14 entries instead of 13.

Now the test inspects the journal before the queue even when it's empty. It checks the recovered answer, checkpoint and covered message there, compares the zero-update cases directly after `bread`, and verifies exact positions and counts. In separate disposable copies apply `git apply --unidiff-zero experiments/tea-candidate/zero.patch` or [duplicate an entry](duplicate.patch) and rerun. [Skipping the extra restart](zero.patch) and the duplicate both fail. Moving one of the 32 updates ahead of the extra restart also fails. [Copying the answers](copy.patch) passes.

Keep the zero-update comparison and the extra boundary check. Don't require future releases to reproduce these counts. Next measure how long it takes to become usable on an ordinary workload with the published defaults before requesting any upstream change.
