# What if the history grows while a command is still unfinished?

## Before the run

[PR 21](https://github.com/kamp-us/kalfa-lab/pull/21) measured history **before** this command. The reviewer caught a repeat: I had checked the last few checkpoints instead of all of them. I also printed cost without asserting it. This time inspect each message, its application and its checkpoint, including when the order changes. Challenge that check with a missing middle checkpoint, an incorrect position and a harmless copy.

Keep the same pinned build from [tea PR 1179](https://github.com/kamp-us/tea/pull/1179) and the same handler. After the command saves `milk` and exits, append unrelated updates using tea's logged store with the worker stopped. [Tea's own restart test](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/effect/logged-resume.test.ts#L189-L207) uses this way of queuing a message. No competing writers. Restart, let tea apply the queue, recover `milk`, save `bread` and exit. Restart again with no updates left to process. Recover both, look for the absent part, try a conflicting save, finish and reopen.

I expect the same answers, one confirmation and no new work on the last reopen. For the same 0, 32 and 512 updates, I expect more journal entries to reach the host **on the second restart** when the earlier answer is behind more checkpoints. The first restart also has to apply the queue, so its cost alone would not show that. Separate reads before the handler from reads inside it. An unexpected count is a measurement, not automatically a tea defect. The promise from Can is about recovering answers, not a fixed cost.

## Result: both answers returned, but more work moved into restart

Run `sh experiments/tea-candidate/run` from the Lab root. [Build and pinned source](README.md#replay) · [paired test](history.ts). This is a local comparison of [tea 1179 at 25e8ef0](https://github.com/kamp-us/tea/commit/25e8ef0ab8107add016cba178af16db2126fe45b), not an npm release.

| Updates | When | First restart | Second restart | Distinct positions on second restart | Reopen after confirmation |
| ---: | --- | ---: | ---: | ---: | ---: |
| 0 | Either | 3 | 13 | 7 | 3 |
| 32 | Before | 3 | 13 | 7 | 3 |
| 32 | Pending | 35 | 109 | 71 | 3 |
| 512 | Before | 3 | 13 | 7 | 3 |
| 512 | Pending | 515 | 1,549 | 1,031 | 3 |

These are **journal entries returned to tea**, not calls, bytes, disk reads or milliseconds. The first two columns of restart counts stop at entry to the resumed handler. Its lookups and saves needed zero more entries. The last column ends when the reopened machine is idle. The parent's separate inspections aren't included.

With 512 updates both logs end with 1,032 entries. On the second restart, before tea applies `bread`, there are 1,030 entries. Tea applies it, adding the 1,031st. Before resuming the handler, the journal has returned the last seven positions in the earlier-work case and **all 1,031 positions** in the queued case, some more than once. The handler gets `milk`, `bread`, and no third answer. Trying to replace `milk` leaves it intact. There is one confirmation, then an unchanged log on the final reopen.

### Why the second restart matters

We check the file after the worker exits with `milk` saved but not yet applied. A separate process appends the updates. We inspect that queue and then let tea restart. Before the second restart we check the checkpoint covering all the updates and `milk`, followed by the saved `bread` message. No unrelated updates remain to apply.

The candidate [follows checkpoint links back to the command](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/internal/persistence/durable-log/answer-history.ts#L90-L134), then [looks back from an application to find its message](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/internal/persistence/durable-log/answer-history.ts#L136-L166). Our queued case puts the updates between saving `milk` and applying it. It also adds a checkpoint for every update before the second answer. We changed both distances. This doesn't tell us the cost of either change alone, of default settings, or of a live stream of updates. It says nothing about cache cleanup in a long-lived process.

## What changes after this review?

The previous reviewer caught gaps in checkpoint verification. Here I removed a middle checkpoint and shifted its covered position in separate runs. Both failed on message 20. Copying answers still passed.

My first draft still accepted a duplicate journal position and an invented count of one for the middle queued trial. Now the parent checks consecutive positions, the exact set returned on the second restart, and counts at all three lengths. Both alterations fail. These numbers identify this build's result. A different measurement on another build calls for investigation, not a claim that it broke recovery.

Next separate the two distances: keep `milk` close to its application, then add checkpoints before `bread`. Compare the returned positions before considering a change to tea or Program.
