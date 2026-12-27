# Is the third read fresh after an interrupted second read?

**Yes, for this fixed sequence.** The third execution read the file once, even when it got the same value as the second. When the second answer was on disk, its retry didn't touch the file. A stop before that write cost one extra read.

[Current one-read host](../../packages/program/src/internal/tool.ts) · [Temporary third position](third.patch) · [Initializer and interruptions](attempt.ts) · [Parent checks](check.mjs) · [Prediction](https://github.com/kamp-us/kalfa-lab/commit/260720f95ca1436a0abe9d1725a9a933f4479c12)

## Before the run

One initializer runs the **same** `ReadTheme({ path: "theme.txt" })` Effect three times. The caller wants the three results in order. When the second call is interrupted, Program must recover its own saved result, not use up the third call. A read that never made it into the log may repeat. The third call must read even if its answer happens to equal the second. The file changes only to mark which execution produced an answer.

Stay on [the pinned packed build](../tea-candidate/program.md) in a temporary Program. Number calls in execution order, not by input or the identity of the Effect. Don't change the one-read host or the [two-read comparison](../two-reads/README.md). Fixed order, sequential calls, one writer, harmless public input and outcomes. No claim about reordered programs, concurrent calls or a published fix.

Try the second append on both sides of the write. Stop the process before the write, stop after it lands, or report a storage failure after writing. On restart allow calls one and two but deny the third. Change the file, allow all three and stop after staging the third result. Delete the file. Finish the original creation and reopen it again. Use a typed missing theme and a valid theme in both orders. Include a case where the last two results are identical. Expect three physical reads, or four if the second never landed. Check the calls where they occur, not only their total.

[The last reviewer](../tea-candidate/program.md) found a test assertion that became the storage failure we expected. This time the **parent** must check what the child actually tried to append, what the journal accepted and what the caller saw, including on the failed write. A failure alone proves none of those. Require exact staged values, applied messages and checkpoint contents, a single confirmation before output and an unchanged idle reopen. Challenge the checks by losing the write evidence, skipping fresh work when values coincide, returning the wrong staged result and copying a saved value without changing its meaning.

## What happened

From the Lab root run `sh experiments/tea-candidate/run --program` with Node 26, pnpm 12 and `gh` access to the upstream archive. This builds [tea `25e8ef0`](https://github.com/kamp-us/tea/commit/25e8ef0ab8107add016cba178af16db2126fe45b) and three temporary Program packages. The first two comparisons still test the ordinary package and the previous two-call case. The third builds on the same [temporary change](../two-reads/positions.patch), with a checkpoint after every application. `sh check` stays on the published baseline.

Six processes per row, one fenced file journal each. The first process saved the first answer. The second tried to save the next answer. The third process found a file containing `light`, rebuilt the first two settings and denied the third call. The fourth allowed the third call and stopped after staging all three. The last two opened the notebook after file deletion. Both returned the same list. `missing` means the initializer received a real `NoTheme` error and supplied a fallback, not that tea lost the answer.

| Stop during second call | First two reads attempted | Third source | Output on both opens | Reads by process |
| --- | --- | --- | --- | --- |
| Before write | dark, missing | light | dark, light, light | 1, 1, 1, 1, 0, 0 |
| Before write | missing, dark | dark | missing, light, dark | 1, 1, 1, 1, 0, 0 |
| After write | dark, missing | light | dark, missing, light | 1, 1, 0, 1, 0, 0 |
| After write | missing, dark | dark | missing, dark, dark | 1, 1, 0, 1, 0, 0 |
| Lost acknowledgement | dark, missing | light | dark, missing, light | 1, 1, 0, 1, 0, 0 |
| Lost acknowledgement | missing, dark | dark | missing, dark, dark | 1, 1, 0, 1, 0, 0 |

The third process's extra read in the first two rows belongs to the **second** position, before permission for the third is refused. The parent checks the ordered lookups, file reader calls, saved answers, staged values, checkpoint positions and state, and the original delivery's confirmation. It compares both pre-output journals to the records after each exit. Reader calls are counted at the test file reader, not at the operating system.

## What changes after this review?

The builder moved the last review's lesson to a different write. With a lost acknowledgement, the child reports `StoreFailed` and the journal contains the second result. [Hide the receipt from the trace](receipt.patch) and both those facts still hold. The parent rejects the incomplete evidence anyway. This checks the observer, not a new failure in tea.

Apply one control at a time in a disposable checkout, for example `git apply --unidiff-zero experiments/three-reads/shortcut.patch`, then run the packed command above. The [shortcut](shortcut.patch) returns `light` without reading. In the first row the answer is right but the missing reader call fails the test. [Staging the first value at position three](wrong.patch) fails despite a real read and correct save. [Copying the staged value](copy.patch) passes all six. The first scratch copies lacked an ES module declaration and failed type checking; those runs did not count. The reported controls ran with the consumer's module settings.

Keep the interruption cases. Don't turn the number three into a Program limit or a new API. Next, test a conditional initializer: if a retry omits the middle call, could the last identical call silently consume its saved result? That is a different question from replaying an unchanged sequence.
