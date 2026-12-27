# How soon can someone get a useful result after restarting?

## Before the run

[PR 23](https://github.com/kamp-us/kalfa-lab/pull/23) counted journal entries. It didn't measure time. Use the same [tea candidate](https://github.com/kamp-us/tea/commit/25e8ef0ab8107add016cba178af16db2126fe45b), this time with its default checkpoint settings. This is a small Watch example directly on tea, not an installed room or a Program migration.

Watch imports two folders of interest from local files and lists changed paths in them with counts. Replay 266 real path changes from the Lab's first 24 main commits through [PR 23's merge](https://github.com/kamp-us/kalfa-lab/commit/605a11cc610f6e9d8756e8ef6f882a1bc0c913af), one message per path per commit. This is a catch-up batch, not an estimate of typical traffic. Keep repeated edits. Include changes both inside and outside the two folders.

Measure the restart **after saving the second answer** in all three schedules. In one, all updates predate the import. In the others they queue after saving the first answer, either before or after applying it. No unrelated updates remain to apply on the measured restart. Use a fresh copy of each crashed journal and a fresh Node process each time. Time from launch until the parent receives the first complete result, including startup and imports. Also time opening the local journal through producing that result within the child. Don't count fixture setup or teardown. Inspect checkpoints; do not set an interval. Run six rounds, each ordering once. Keep every observation. No pass/fail latency target.

I expect both folders to survive and the correct list to arrive without reading the files again. Earlier work may be faster, but process startup could hide the difference. Don't assume the previous entry counts imply any particular delay. One local machine, warm filesystem, no network or UI.

The closest miss was an omitted restart that left the final log unchanged. Check each crash boundary and the actual response received, not a later state. A ready signal alone, a wrong result missing the second folder and a repeated journal instead of independent restarts must not earn a timing. Accept copied values. A missing or failed trial makes the comparison incomplete.

## Result: the caller got the list in about 0.23 seconds

On a clean build, the three medians were within 3.5 ms of each other. **No schedule was consistently fastest across runs.** That isn't proof of equal speed. It means this experiment didn't show a delay large or consistent enough to justify asking for a tea change.

```sh
sh experiments/tea-candidate/run --watch
```

Use a Lab checkout containing the history through `605a11c`. From a source archive, supply such a checkout as the argument after `--watch`. See [build requirements](README.md#replay). Git supplies only a list of paths. [The parent](time.mjs) checks its exact bytes before generating the journals. The [Watch process](watch.ts) runs against the packed candidate. Both folder files get deleted after their respective saves. The parent requires both recovered folder names, the correct active folders and the exact sorted list: 49 changes to 39 distinct files under `packages/program/` and `examples/notes/`.

Each number below is the median of six fresh processes in milliseconds on macOS arm64, Apple M2 Max, Node 26.13.0. Each cell is **launch to complete reply / journal open through result**. [All observations in run order](watch-samples.json) include slow trials, with no trimming. The first two runs reused the same candidate tarball. The last run built it again from the pinned commit.

| Run | Updates before import | Queued after applying folder 1 | Queued before applying folder 1 |
| --- | ---: | ---: | ---: |
| First draft, weaker checks | 208.0 / 16.3 | 207.5 / 17.2 | 210.3 / 19.3 |
| Stronger checks | 209.7 / 16.2 | 210.0 / 17.4 | 208.7 / 18.7 |
| Clean build, stronger checks | 229.0 / 19.4 | 227.8 / 18.6 | 231.3 / 20.3 |

The parent starts the clock immediately before spawning Node. It marks receipt when the full newline-terminated reply arrives. It accepts the time only after checking the payload, successful exit, unchanged journal prefix and the application and confirmation appended for the original command. The child clock starts before opening the journal, after imports and machine definition, and ends once it builds the list. It includes recovery, not just tea's own code. The outer clock also includes process startup, module loading, serialization and delivery. Don't attribute their difference to any one of these.

The default settings produced two checkpoints per journal. All 266 changes had already been applied before this last crash. The interrupted worker had saved the second folder, but tea hadn't applied it yet. The parent copies and checks that journal before each timed launch. This warms the filesystem. Neither clock covers draining the earlier queue, cold disk startup, rendering results or the time to detect a crash. This example isn't a measurement of the installed product or an actual user's perception.

## What changes after this review?

PR 23 taught us to inspect the actual intermediate state. A ready signal, dropping matches from the second folder or reusing an already resumed journal failed in the first draft. But I could still label copies of the first schedule as all three and pass. All three return identical lists. Removing the checkpoints also passed even though their absence was printed.

Now the parent checks the saved and applied positions and checkpoint coverage in every copy. In separate disposable copies apply `git apply --unidiff-zero experiments/tea-candidate/wrong-journal.patch` or [remove the checkpoints](no-checkpoints.patch), then rerun. [Relabeling the journal](wrong-journal.patch) and missing checkpoints fail. [Copying the reply](copy-reply.patch) passes. These are controls, not extra timing samples.

Keep correctness checks independent of the timing numbers. Next test the published update when available. If we need a measure of catching up after downtime, start with the queue still waiting, not the last restart here.
