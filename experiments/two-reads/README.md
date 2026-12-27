# Can the same Tool run twice without replaying the wrong result?

**Keep the one-read limit.** In a disposable build with two reads, the first saved answer was `dark`. After a checkpoint the first lookup missed. The worker read `light` instead and published it. Even the next process got `light`. The original numbered answer still said `dark`.

[Current single-read host](../../packages/program/src/internal/tool.ts) · [Temporary change](positions.patch) · [Two calls](attempt.ts) · [Parent checks](check.mjs) · [Prediction commit](https://github.com/kamp-us/kalfa-lab/commit/853e3543b6a47c3e95e80cd253b284f909858479)

## Before the run

[Program today](../../packages/program/src/internal/tool.ts) deliberately rejects a second creation Tool. Keep that guard. Try a disposable packed Program with two sequential positions in the same unfinished creation. Use the same `ReadTheme({ path })` Effect twice, not two differently named Tools. No new author keys. Use published tea 0.44.0, not a proposed release.

**Program's promise to test:** when the initializer repeats the same sequence, each execution gets its own saved answer. On a retry the first call must not take the second result or touch the file again. This says nothing about a changed program silently reordering identical calls. The author permits retention of the public theme, missing-theme error and path, not the rest of the file.

[Can's last catch](https://github.com/kamp-us/kalfa-lab/pull/26#issuecomment-8132410383) was an initializer swallowing a mismatch. Try it at the second call, after successfully consuming the first. Require refusal before the final answer, even if the author catches the defect. Then restore the original code. Also try omitting the second call. Count actual reads and check the first staged value before the second permission check. Inspect each application, the whole log and original delivery before using outputs. Change a file to mark distinct results, not to claim the two reads should agree.

Stop after saving the first answer. Deny the second call, then allow it on a changed file and stop after its save. Retry with another change. Test success then typed failure and the reverse. At defaults I expect both original results, one read per position in total, and an idle reopen without work. Force a checkpoint when applying the second answer separately. [The previous tea failure](../tea-parts/README.md) predicts an extra first read then. Check whether the caller gets the replacement, the original or a refusal. A later refusal cannot hide a repeated read.

Challenge the test with a reused position, a wrong answer returned after a real read, a caught second mismatch counted as a match and a harmless copied answer. Preserve any failure. This is an experiment with harmless reads in one writer, not permission to repeat arbitrary outside work or adopt an upstream workaround.

## What the caller saw

Run from a Lab checkout with Git history through [PR 26](https://github.com/kamp-us/kalfa-lab/commit/178bc070d7ac5fa1b4ada7763620851a2852c164), Node 26, pnpm 12 and `patch`. The runner packs a temporary copy of that Program on its locked tea 0.44.0. The ordinary `sh check` still tests the unmodified host.

```sh
sh experiments/two-reads/run              # desired behavior: fails on these two checkpoint cases
sh experiments/two-reads/run --reproduce  # passes only for this exact pattern
```

| First two saved results | Default | Default with two extra refused attempts | Checkpoint on final recovery |
| --- | --- | --- | --- |
| dark, missing | dark, missing | dark, missing | **light**, missing |
| missing, dark | missing, dark | missing, dark | **light**, dark |

`missing` is the author's label for a decoded `NoTheme` error. It is not an absent journal entry. Each row runs a fresh creation per column. The first and last columns have the same stops and input changes. The middle column checks a separate behavior.

1. Save the first result, stage it, then exit. Change the file. Deny the second call on restart. Check that the first value is already staged and the second call hasn't touched the file.
2. Allow both. Restore the first answer, perform a second real read of the same path and stop after staging the pair. The parent finds both numbered answers under the same creation command. Change the file to `light`.
3. For the middle column only, catch a mismatch at the second position, then try omitting the second call. Neither attempt may finish creation or add a new answer.
4. Finish the original initializer. The last column requests a checkpoint after each application on this process only. The journal acknowledges a checkpoint covering the second answer before the two lookups. At defaults neither answer has a checkpoint here.
5. In that last column only, the first lookup returns nothing. The temporary host reads again. Saving the replacement under position 1 returns successfully but does not replace the original message. The host uses the **new read** to build the final cells. The caller gets those cells twice, including after another process opens the notebook without reading anything.

The parent checks the journal after each exit, including the prefix, answer IDs, applications, checkpoint sources and state. The child checks application and confirmation before reading the output. Independent review caught a timing gap: only the parent checked the full log, after use. Now the child also records the entire log before each output and the parent requires an exact match with the log it checks after exit. My first check also required the final application to precede confirmation. I saw the opposite order in one run. The test now requires both before the caller reads, without imposing an order between them.

[Can confirmed the lookup bug](https://github.com/kamp-us/kalfa-lab/pull/19#issuecomment-8130436406). Publishing a replacement is a consequence of the **temporary host's** decision to use the latest read after a missed lookup. This did not happen in the default short trials. We did not test a published fix, changed plan meaning, concurrency, or arbitrary histories. This is not a report of lost data in the product.

## What changes after this review?

[Can's previous challenge](https://github.com/kamp-us/kalfa-lab/pull/26#issuecomment-8132410383) exposed the deliberately broken second position in this test: consuming the mismatch let the author finish with only one value. Keep checking for that after a valid first call.

The builder found a new gap. Skipping the attempted replacement save passed all six initial comparisons because the final journal and output were identical. The parent now requires the individual lookup results and completed saves in order with the reader and staged values. A completed save is not proof that tea replaced the original.

Apply one control in a disposable checkout, for example `git apply --unidiff-zero experiments/two-reads/skip.patch`, then run `sh experiments/two-reads/run --reproduce`. [Skipping the save](skip.patch), [using the first position twice](reuse.patch), [returning the wrong result after a real read](wrong.patch) and [counting a caught mismatch](swallowed.patch) fail. [Copying the saved answer](copy.patch) passes.

Keep this as a negative example, not an implementation. Before lifting the limit, verify the actual published update against both this caller and the original lookup cases.
