# Which notebook did the script reach?

```fabsh
desk with { book: @mine } as one
desk with { book: @other } as two
@one scan --path src/cart.ts --change c1
@two scan --path src/cart.ts --change c1
```

The person who started `one` expects only `mine` to be read. For `two` it's `other`. Both books start with identical rows. Can we tell if the wrong book answered even then?

## Before testing

The [old shell trial](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-replace/fabsh.test.ts#L22-L81) parsed a request the target couldn't take. A [replacement trial](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/replace/test/replace.test.ts#L342-L375) confused a book that hadn't been filled with an empty one. Both read, not rerun. In [the packed Lab](../../lab/brief/README.md) the right reader ran but a shared cache returned the wrong rows. A prior local prompt experiment needed a test adapter. It did not run the opposite archives through the shell.

Keep the same script and Brief throughout. Reverse which book each job gets. Scan both, archive 7 in the first book and 9 in the second, then scan both again. With equal lengths the matching IDs must now be 9 and 7. For every scan compare the declared role and launch, the runner's saved send, the provider entered, the actual book read and the applied report. Check the idle job before its next scan can hide a mistake.

Prediction: the saved send and report together will miss a visit to the other book while the rows are identical. Recording where the data was read should catch it. The reader trace alone will still miss the shared cache. A copy of the rows must pass. Compare the same scans in both assignments. Ask an independent reviewer for a different mistake. Keep the first miss, even if it means the observer needs work. No replacement during a call in this comparison.

## What ran

Run `sh experiments/brief-script/run` from the Lab root with Node 26, pnpm 12, Git and an authenticated GitHub CLI. This separate experiment downloads [the pinned product](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9) and installs both frozen dependency sets in a temporary directory. It runs strict TypeScript checks and Vitest. `sh check` doesn't download or run this experiment.

1. The product prompt starts [desk.fab](desk.fab) twice. It selects the process for `book` through `with`. Naming `@missing` explicitly fails with `unknown-actor`. We didn't try omitting `book` or revoking access. An incompatible provider fails with `binding`. The direct native form `brief with { book: @mine } as blocked` fails with `unsupported`. These three prompts leave no recorded sends before the two launches.
2. [Product Brief](brief.fab.ts) asks for `active` and emits `reported`. This is a separate author file from [Lab Brief](../../lab/brief/Brief.ts). The two versions of `@kalfa/program` have different APIs. Brief doesn't name either notebook. A typed scan stands in for Watch.
3. The [fixture patch](fixture.patch) lets the [prompt test host](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/os/src/PromptBinding.test-support.ts#L327-L346) supply one more operation. Two `paper` processes advertise it. The test host implements it, not the process bodies. For each read it starts a [child](notes.ts) that reopens the chosen file journal with the packed Lab Notes. The script runner, checker and resolver are unmodified.
4. [The test](brief-script.test.ts) checks the saved role at launch, then compares both child inboxes and both jobs' applied reports after every scan. It checks the child and provider IDs, operation, version and input on saved sends. Two extra test observations record entry to the adapter and the name logged inside the Notes output handler. Neither is public notebook identity evidence. The test trusts its mapping from fixture names to directories.

## What fooled the check

An independent reviewer spotted that a caller alternating between jobs by launch position would pass if the scans also alternated. We tried both orders after the archives, keeping the launches fixed. Every variant got four scans, both assignments and both final orders. The position mistake changes the command sent by the test caller, not the product's resolver.

| Variant | First difference from the caller's plan |
| --- | --- |
| Original or copied rows | None |
| Adapter opens the other book on the first read only | Only the Notes handler log differs, at `one/c1`. Even the saved provider and complete report agree. |
| Cache the first list of each length | Only the reports differ. Whichever job scans second after Archive gets the first one's answer. |
| Caller chooses by position | No difference in launch order. In reverse order the first `two/c2` goes to `one`. All five checks notice. |

The [first run](https://github.com/kamp-us/kalfa-lab/blob/09f253b458c8869359331a49c9a6c04455dd304a/experiments/brief-script/brief-script.test.ts#L64-L71) failed both cache cases. I expected `two/c2` to expose the mistake, as if `one` had gone first. But `two` now went first, and both archives preceded the reads. The corrected test varies just the order of the last pair too. In launch order both reports say 9. In reverse order both say 7. It checks those values, not just that something failed. A green test for a broken version means it reproduced the stated difference or miss. A second reviewer noticed that a missing log entry could look like a wrong read. The test now requires the exact sequence for that control, including the first visit to the other book.

## What changes after this review?

Keep the opposite archives from the previous comparison. Also vary invocation order independently of launch order. Don't infer which notebook was read from a saved provider ID. This doesn't mean fabsh should inspect hidden TypeScript. Next, compare reopening the original notebook with opening another that holds the same notes. This test doesn't establish replacement behavior, a public inspection API or an installed room.
