# Is the third read fresh after an interrupted second read?

## Before the run

One initializer runs the **same** `ReadTheme({ path: "theme.txt" })` Effect three times. The caller wants the three results in order. When the second call is interrupted, Program must recover its own saved result, not use up the third call. A read that never made it into the log may repeat. The third call must read even if its answer happens to equal the second. The file changes only to mark which execution produced an answer.

Stay on [the pinned packed build](../tea-candidate/program.md) in a temporary Program. Number calls in execution order, not by input or the identity of the Effect. Don't change the one-read host or the [two-read comparison](../two-reads/README.md). Fixed order, sequential calls, one writer, harmless public input and outcomes. No claim about reordered programs, concurrent calls or a published fix.

Try the second append on both sides of the write. Stop the process before the write, stop after it lands, or report a storage failure after writing. On restart allow calls one and two but deny the third. Change the file, allow all three and stop after staging the third result. Delete the file. Finish the original creation and reopen it again. Use a typed missing theme and a valid theme in both orders. Include a case where the last two results are identical. Expect three physical reads, or four if the second never landed. Check the calls where they occur, not only their total.

[The last reviewer](../tea-candidate/program.md) found a test assertion that became the storage failure we expected. This time the **parent** must check what the child actually tried to append, what the journal accepted and what the caller saw, including on the failed write. A failure alone proves none of those. Require exact staged values, applied messages and checkpoint contents, a single confirmation before output and an unchanged idle reopen. Challenge the checks by losing the write evidence, skipping fresh work when values coincide, returning the wrong staged result and copying a saved value without changing its meaning.
