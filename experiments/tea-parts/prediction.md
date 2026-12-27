# Can one unfinished command get both of its saved results back?

[Tea's `CellAnswers`](https://github.com/kamp-us/tea/blob/ea67da9d7d138b0e0c9595ebdbdd94233ad2d6b5/packages/tea/src/effect/answers.ts#L16-L34) says a saved part can be read on another run of that delivery. [The completed import](https://github.com/kamp-us/kalfa-lab/pull/18) didn't need partial results. This directly tests tea, with two synthetic results that are safe to store. It does not change Notes or decide which Tool data may be kept.

An earlier local probe on 0.44.0 lost the first of two answers. This is a reproduction, not a new discovery. Last time we nearly inferred an intermediate write from the next call. This time record both `kept` lookups and a never-saved part **before any repeated file read**. A changed file is only a marker; a saved part missing from the lookup is the failure.

## Before the run

One real fenced journal and one pending command per trial. Use three Node processes. The parent inspects the full journal after each process. Confirm the same delivery, both numbered messages, actual application and checkpoint records. Count successful source reads at the reader itself.

1. Read `milk`, save under 1 and exit without finishing the command.
2. Expect `milk` for 1. Read `bread`, save under 2 and exit again.
3. Expect `milk` and `bread` on the same command. Part 3 must still be absent. If lookup says a result is missing, measure what a retry would read from a changed local file; never replace the stored answer.

Predict: with no checkpoint in this short history, both saved results return. With `snapshotEvery: 1`, the first lookup in process three will report no result even though the journal still contains `milk`. Switch the order of part numbers too. If the oldest result disappears rather than part 1 specifically, reversing the numbers should lose part 2. A valid implementation that returns copies must pass. Missing trace, a different command, wrong result, missing journal entry or a stop in the wrong place would invalidate that diagnosis.
