# Can the same tree serve an editor and a running script?

Run `sh packages/fabsh/run --challenge`. [examples.mjs](examples.mjs) reads every checked-in example through a packed installation, checks the nodes against the Effect schema and reconstructs the source from the tokens. This is a syntax check, not evidence of execution. See the [code map](../../../packages/fabsh/README.md) for the compiler and runtime.

Before the change, all eleven examples had faults in `read(..., 'script')`. The running Lab reused the scanner but ignored faults in the body and parsed those tokens itself. The [earlier two-call check](../../../packages/fabsh/test/route.test.mjs) even required `read` to reject a handler that `parseRoute` accepted. It now requires agreement on that handler and rejects lossy projection of a mapping.

## Challenge the reader

[Builder](builder.mjs) saw the previous reader and body code. [Blind](blind.mjs) saw the same promise and examples without the implementation. Each had 24 calls to `read` and `hint`. A third author supplied [seven altered answers and two valid alternatives](variants.mjs). [Scoring](compare.mjs) requires an assertion after an observable change. An API exception, a check that crashes, an unchanged response and a failing original earn no credit.

The first build passed the builder but lost the next valid handler after a missing `)`. Blind stopped there. After recovery was fixed it reached an ambiguity in the test instructions: it expected `commit` rather than the original `--commit`. The compiler and builder both expect the full flag. The original blind run gets no score. The checked-in blind suite corrects that one expectation. The corrected suites each caught all seven changes and accepted both copies. They did not test every valid placement of a line break.

## What they missed

- A leading `#reviewed!` on a new line after `->` in a group was read as a room post. The [ending check](../../flow/fom/finality/check.mjs) caught it when the diagnostic moved. The [reader regression](../../../packages/fabsh/test/ast.test.mjs) compares a grouped destination with a real post.
- The old `{ commit, repo }` operation header stopped the job at the right character but lost its `fabsh/operation-fields` code. [The argument checks](../../flow/fom/arguments/builder.mjs) inspect the public report and native opens, not just refusal.
- A prompt connection briefly accepted source and a separate node, allowing a caller to check one edit and save another. The [connection check](../../flow/fom/prompt/subscriptions/check.mjs) offers different fields with identical types. Only the saved text decides what can run.

## Break the compiler without changing the reader

[This compiler test](../../flow/fom/compile.test.mjs) uses just a node and two real declarations. It cannot prove who receives a request. In a disposable copy, change the `Call` construction in [compile.ts](../../flow/fom/compile.ts) to choose `left` whenever the operation is `review`. Run [the question subject](../../flow/fom/questions/subject.mjs) for `left`, then `right`, with a scan, restart and `keep` reply. The scan still succeeds. The first observer crashed trying to read a missing question. No credit. It now checks the two notebooks first and catches the extra review in `left` when the file chose `right`. The unchanged compiler and a version that copies the operation record both pass. Use `sh lab/flow/fom/composition/run --questions` for the full room check.
