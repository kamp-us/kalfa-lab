# Can an interrupted import keep the first file without committing the notebook?

[PR 15](https://github.com/kamp-us/kalfa-lab/pull/15) checked which notebook received an edit after a completed import lost its reply. We missed a caller writing its ID too late, and two absent IDs could compare equal. Check **at the stop**, not just on reopen. Keep this request and notebook fixed. Verify the source read, its own saved answer, and the later complete import as separate facts. A caller cannot tell them apart from the list alone.

[Today’s packed initializer](../../packages/program/test/Import.ts) reads notes, stages inserts, then reads policy. [Its tests](../../packages/program/test/initializers.test.ts) keep even the source text out of the journal on a Policy rejection. A restart before the complete import is saved can read different files. [Can’s suggestion](https://github.com/kamp-us/kalfa-lab/pull/4#discussion_r5063668317) and [the previous experiment](../../packages/program/initializers.md#can-we-avoid-the-extra-journal-read) dealt with one complete answer. Try one numbered **source** answer during the existing tea command instead, then let both initializers run again. Do not remember permission or mark the initializer done. Use a temporary package build, no permanent host API.

## Prediction before implementation

Use real files and one fenced writer. A separate Node process exits after reading `cart` and `login`. Inspect every successful file read at the reader, the stored notebook ID, pending work and messages before changing the source to `rice`. Reopen in a fresh process. Check the public list and the next Save ID, then reopen again. Use the same three processes and one Save for each ordinary case.

- Current code, and a candidate stopped **before** saving the file answer: two source reads, `rice` 7, next 8.
- Candidate stopped **after** saving that answer but before reading policy: one source read, `cart` 7 and `login` 8, next 9. A variant returning a copy should also work. A version ignoring an already saved read should fail. Try the same mistake with an unchanged source to see which check notices.
- Control: stop after saving the complete import. Both should use the completed state without reading either file again.
- Important counterexample: deny the import at Policy. I expect no ready client or committed cells in either build, **but the candidate will already have stored the text**. Inspect the raw journal. If so, reject that version as a transparent change to existing imports. A different storage or permission contract needs a separate decision.

A previous two-answer probe on tea 0.44.0 lost the earliest part across a short checkpoint window. This is deliberately one source answer, not a claim about arbitrary Tools, repeated outside effects or general replay. Missing evidence or a failure to reach the intended stop is not a pass.
