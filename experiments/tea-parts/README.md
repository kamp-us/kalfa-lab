# An unfinished command can lose access to a saved answer

On npm `@kampus/tea` 0.44.0, the same delivery could still find `milk` after the first restart. After tea wrote a checkpoint for the **second** result, `kept` returned `undefined` for `milk`. The file journal still contained both answers. Reversing the part numbers moved the miss to part 2. This is a lookup failure, not deletion of the original message.

[Command](command.ts) · [Independent checks](check.mjs) · [Prediction](prediction.md) · [Question to Can](https://github.com/kamp-us/kalfa-lab/pull/19#issuecomment-8129929485)

## Reproduce from the repo root

```sh
sh experiments/tea-parts/run              # Fails the desired contract on 0.44.0
sh experiments/tea-parts/run --reproduce  # Passes only for the observed pattern of misses
```

Both commands run all eight trials. The second tests the diagnosis, not the desired behavior. A fix should turn the first green and invalidate the second. Neither runs under `sh check`. The runner checks the original tea version and the exact Program lockfile before installing in an empty temporary folder (Node 26, pnpm 12, Effect 4.2.2). If dependencies change, replay from the [PR 19](https://github.com/kamp-us/kalfa-lab/pull/19) merge commit rather than updating this historical comparison. The machine uses tea directly, without importing Program. The first type check needed the same `exactOptionalPropertyTypes` option as the package.

## One trial

The command is allowed to store these two synthetic strings. The model counts applications but does not keep the strings. One writer uses a fenced file journal. A checkpoint is a saved starting point for recovery. The parent inspects the full journal after every child exits.

1. Read `milk`, save it as the first answer and exit after `save` returns. The command hasn't finished.
2. On restart, tea applies the first message. The command gets `milk` from `kept`, reads `bread` for the other part, saves it and exits again.
3. On the next restart, tea applies the second message. The command records the delivery ID and the results of `kept(1)`, `kept(2)` and `kept(3)` before any file read. Part 3 was never saved. Only after a miss for a saved part does the probe reread its changed source. It exits without saving that replacement or confirming the command.

All eight histories contain one birth, the two original messages and one application per message under the original command. No confirmation. The child checks which checkpoint the journal acknowledged on this boot before the lookups. The parent checks each actual checkpoint's position, covered message and state, not just the requested interval. The two intervals are 1 and 1000. For this short history 1000 gives no checkpoint. We vary the setting on each restart to separate the two applications.

| Checkpoint written when applying | Saved 1 then 2 | Saved 2 then 1 | Extra reads per trial |
| --- | --- | --- | ---: |
| Neither | Both returned | Both returned | 0 |
| First only | Both returned | Both returned | 0 |
| Second only | Missing 1 | Missing 2 | 1 |
| Both | Missing 1 | Missing 2 | 1 |

The extra read returned `rice`. Changing the file makes a repeat visible. It does not cause the missing lookup. **No earlier checkpoint is needed to reproduce this.** The miss already happens in the process that writes the checkpoint for the second answer. We didn't test the default interval here.

## Why the distinction matters

[CellAnswers.kept](https://github.com/kamp-us/tea/blob/ea67da9d7d138b0e0c9595ebdbdd94233ad2d6b5/packages/tea/src/effect/answers.ts#L16-L34) describes getting a result from an earlier run of this delivery. But [the engine](https://github.com/kamp-us/tea/blob/ea67da9d7d138b0e0c9595ebdbdd94233ad2d6b5/packages/tea/src/internal/engine/loop.ts#L1087-L1094) asks a [lookup limited to recent messages](https://github.com/kamp-us/tea/blob/ea67da9d7d138b0e0c9595ebdbdd94233ad2d6b5/packages/tea/src/internal/persistence/durable-log/format.ts#L54-L58). After [writing a checkpoint](https://github.com/kamp-us/tea/blob/ea67da9d7d138b0e0c9595ebdbdd94233ad2d6b5/packages/tea/src/internal/persistence/log-store.ts#L593-L606), the store [removes older entries from its in-memory index](https://github.com/kamp-us/tea/blob/ea67da9d7d138b0e0c9595ebdbdd94233ad2d6b5/packages/tea/src/internal/persistence/log-store.ts#L324-L346). The command can outlive that index.

Until the contract is clear, don't treat a missing lookup alone as permission to repeat outside work. This experiment doesn't change tea or Kalfa. [PR 18](https://github.com/kamp-us/kalfa-lab/pull/18) recovered one complete import, not several individually saved results. [PR 16](https://github.com/kamp-us/kalfa-lab/pull/16) still rules out automatically storing raw Notes inputs.

## What changes after this review?

An earlier probe already saw the miss. [The first runnable version](https://github.com/kamp-us/kalfa-lab/commit/df1369650f7d45859bdbd98fceeca94ff90b04f7) checked both orders. It rejected swapped answers and missing checkpoints, but I found two ways to fool the observer. To try one on a disposable copy, use `git apply --unidiff-zero experiments/tea-parts/hole.patch`, then the `--reproduce` command.

- [Skip the lookup for part 3](hole.patch), leaving an empty array slot. JSON turned that into the same `null` as a genuine miss. Each result now names the part. The incomplete trace fails.
- [Change which message a checkpoint covers](location.patch). The count didn't change. The parent now rejects the wrong position. A [copy of each returned value](copy.patch) still reproduces the same pattern.

The independent reviewer caught that a Program upgrade could also change this test's version of tea. The runner now rejects changed dependencies before the trial starts.

Umut and Can asked us to distinguish test markers from findings. The finding is that an already saved message and a never-saved one can look identical to this caller. Next, challenge a candidate fix with a long unrelated history. Check saved, repeated and never-saved parts before and after restart, count the journal entries read, and check what the store retains once the command finishes. Returning the right answers by scanning all history would not settle that cost.
