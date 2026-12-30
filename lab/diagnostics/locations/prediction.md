# Can a command preserve relationships it doesn't know by name?

[The standalone caller](../../../packages/diagnostics/test/overnight.test.mjs) already distinguishes two codes at one position. It cannot say both where `$proposal` was introduced and which handler cannot read it. The [existing reader](../../../packages/fabsh/src/Syntax.ts) has related ranges but no names for those relationships. [Earlier author mistakes](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/reading/errors/mistakes.ts) checked that an undeclared failure was a type error (read, not rerun). They don't check a report leaving the author’s package.

## Caller promise

One primary `location`. A code can also require named `relatedLocations`. Each named field holds one `{ location, message }` or a nonempty list of them. The declaration, not the caller’s fields, decides. A typed caller should fail to compile if it omits `errorHandler`, invents a role in a literal, or supplies an empty list. A malformed JavaScript report must fail before the receiving service sees it. A command that knows nothing about the declaring package must be able to read, forward and display these roles. A code without related locations must still work.

The [previous miss](../README.md) was the next good report after a rejection. This time keep the primary message and location fixed, reverse only two related locations, then reject bad input and report again. Compare the carried data and what actually reaches the service and collector. Vary a later item in a list. A valid implementation may copy records. Preserve the order of a list, not the insertion order of field names.

## Prediction before the run

At least one suite may miss changed relationships when the main message still looks right, or an invalid later list item. Keep the old controls separately. For this round the builder and independent verifier each get 200 nonblank lines across type and runtime tests, 36 report attempts and 20 seconds per runtime version. Freeze both before exposing the independent fault author's cases. A skipped test, crash or missing observation earns no credit. Only a failed assertion counts. Report the original scores separately from repairs and follow-ups.

This tests the private Diagnostics package. No compiler decisions, new location kinds, product integration or general schema traversal.
