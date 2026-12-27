# Can the same Tool run twice without replaying the wrong result?

## Before the run

[Program today](../../packages/program/src/internal/tool.ts) deliberately rejects a second creation Tool. Keep that guard. Try a disposable packed Program with two sequential positions in the same unfinished creation. Use the same `ReadTheme({ path })` Effect twice, not two differently named Tools. No new author keys. Use published tea 0.44.0, not a proposed release.

**Program's promise to test:** when the initializer repeats the same sequence, each execution gets its own saved answer. On a retry the first call must not take the second result or touch the file again. This says nothing about a changed program silently reordering identical calls. The author permits retention of the public theme, missing-theme error and path, not the rest of the file.

[Can's last catch](https://github.com/kamp-us/kalfa-lab/pull/26#issuecomment-8132410383) was an initializer swallowing a mismatch. Try it at the second call, after successfully consuming the first. Require refusal before the final answer, even if the author catches the defect. Then restore the original code. Also try omitting the second call. Count actual reads and check the first staged value before the second permission check. Inspect each application, the whole log and original delivery before using outputs. Change a file to mark distinct results, not to claim the two reads should agree.

Stop after saving the first answer. Deny the second call, then allow it on a changed file and stop after its save. Retry with another change. Test success then typed failure and the reverse. At defaults I expect both original results, one read per position in total, and an idle reopen without work. Force a checkpoint when applying the second answer separately. [The previous tea failure](../tea-parts/README.md) predicts an extra first read then. Check whether the caller gets the replacement, the original or a refusal. A later refusal cannot hide a repeated read.

Challenge the test with a reused position, a wrong answer returned after a real read, a caught second mismatch counted as a match and a harmless copied answer. Preserve any failure. This is an experiment with harmless reads in one writer, not permission to repeat arbitrary outside work or adopt an upstream workaround.
