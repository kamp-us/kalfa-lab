# Both saved answers came back on the proposed tea fix

[Run the packed Program consumer and recover two Tool reads](program.md), then [distinguish an interrupted second call from a fresh third call](../three-reads/README.md). `sh experiments/tea-candidate/run --program` uses the same pinned build with the Lab host instead of a direct tea machine.

[Watch with all 266 changes still waiting](catch-up.md). Run `sh experiments/tea-candidate/run --catch-up` to compare a full queue with an already processed batch in the same run.

[Time to the first usable Watch result](watch.md). Run `sh experiments/tea-candidate/run --watch` for a local replay with default checkpoint settings and 266 file changes from this repository.

[Apply the first answer before queuing updates](distance.md). With 512 later checkpoints, the restart after `bread` received 1,037 entries even with `milk` next to its application.

[Earlier comparison: updates queued between the answers](pending.md). All answers still returned. With 512 queued updates the second restart received 1,549 entries instead of 13, including repeats.

[Can asked us](https://github.com/kamp-us/kalfa-lab/pull/19#issuecomment-8130436406) to keep both save orders. [Tea PR 1179 at 25e8ef0](https://github.com/kamp-us/tea/commit/25e8ef0ab8107add016cba178af16db2126fe45b) passed **8/8** against the [same independent checks](../tea-parts/check.mjs) that passed **4/8** on [npm 0.44.0](../tea-parts/README.md). The earlier result stays pinned. This doesn't upgrade Program or test an npm release of the fix.

## Replay

```sh
sh experiments/tea-parts/run --reproduce  # published release: verify the four misses
sh experiments/tea-candidate/run          # candidate: eight recoveries and nine history trials
```

The [runner](run) needs `gh` access to the public tea archive, Git, Node 26 and pnpm with version switching (tea uses 10.2.1, the consumer used 12.26.0). It builds the exact upstream commit with its own lockfile, packs it and installs the tarball into a temporary consumer. Both packages call themselves 0.44.0, so it checks the installed `dist` against the candidate build. It checks the Lab lockfile and original case and grader before applying the [handler change](handler.patch). No source checkout or published package is changed. These comparisons are separate from `sh check`.

## The eight original trials

The only adaptation is to wrap the handler in `recover(handler, { _tag: "repeat" })`. That says the handler may run again on restart. It is safe for these synthetic file reads, **not** a default for other work. The handler still checks `kept` before trying the file.

| Checkpoint when applying | npm 0.44.0 | Proposed fix |
| --- | --- | --- |
| Neither answer | Both orders pass | Both orders pass |
| First only | Both orders pass | Both orders pass |
| Second only | First saved part missing in each order | Both orders pass |
| Both | First saved part missing in each order | Both orders pass |

On the candidate, `kept` returned the original `milk` and `bread` for their respective parts. Part 3, never saved, was absent. There were no repeated source reads. The log still held both original messages for the same pending delivery.

## Does earlier work change how much tea requests?

[The second test](history.ts) adds unrelated counter updates **before** the command. Each trial uses four fresh processes, a fenced file journal and a checkpoint per applied message. Save `milk`, exit, resume and save `bread`, exit, resume again, try to replace `milk` under the original part and finish. The original `milk` wins. One confirmation, two answers. A final reopen runs no handler and appends nothing.

| Earlier updates | Final log entries | First restart, before handler | Second restart, before handler | Reopen after confirmation |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 8 | 3 | 13 | 3 |
| 32 | 72 | 3 | 13 | 3 |
| 512 | 1032 | 3 | 13 | 3 |

These counts sum **entries returned** by the journal to the host, including duplicates. That's why 13 can exceed the size of the log. The handler's checks and saves on both restarts requested zero additional entries. The parent's inspection uses a different journal instance and isn't counted.

This is not a claim about disk bytes or time. The [Node adapter](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/node/index.ts#L440-L449) can scan the underlying file to build its own index. Older work before the command is different from [many checkpoints while the same command stays unfinished](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/internal/persistence/durable-log/answer-history.ts#L106-L137). The [follow-up](pending.md) measures one queued case, not in-memory cleanup after confirmation.

## What changes after this review?

[PR 19](https://github.com/kamp-us/kalfa-lab/pull/19) caught missing lookup evidence and a historical version that could drift. This time the installed build matters more than its version label. I also challenged the new cost test before review. Its first draft printed the counts without comparing them. Adding an unnecessary full read raised the second restart from 19 to 83 to 1043 entries in the altered version and the draft still passed. Omitting the conflicting save passed too: nothing had tried to replace the answer.

Now each trial must match the short trial's counts and report which saves completed and what each lookup returned. In separate disposable copies apply `git apply --unidiff-zero experiments/tea-candidate/scan.patch` or [skip the save](skip.patch), then rerun. [The extra scan](scan.patch) and omitted save fail. [Copying the values](copy.patch) passes. Those are planted mistakes in the test, not bugs found in tea.

The independent reviewer caught a repeat of PR 19's checkpoint mistake in the new test. Dropping the first tick's checkpoint or changing the message covered by the last checkpoint passed. Now each applied message must match its own checkpoint position and state. Both alterations fail. The reviewer also caught a shell error: simulated install and build failures still reached packing. Explicitly chaining the build steps stopped both at the failure.

[Next comparison](pending.md): distinguish work before a command from work while it is pending. Hold the first answer open across increasing numbers of checkpoints. Require the same result and measure entries returned before and during lookup separately, without assuming the same cost.
