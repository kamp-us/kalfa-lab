# Can two initializers share one checked read, even on replay?

**Yes, for these two callers.** The author creates `const source = read("theme.txt")` once. Preview and final each run `yield* source` in their own registered initializer. The reader checks permission every time, before invoking the Tool. Each initializer decides how to handle a missing theme. Neither needs to know if the result came from a file or the journal.

[Current one-read host](../../packages/program/src/internal/tool.ts) · [Experiment reader](Reader.ts) · [Callers](attempt.ts) · [Parent checks](check.mjs) · [Prediction](https://github.com/kamp-us/kalfa-lab/commit/2641686e3ca14ba98c754e48b87901e20c799505)

## Before the run

[Chief 2's earlier tests](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-attack/attack.test.ts#L164-L201) caught a wrapper running a handler twice and a wrapper converting a declared failure to a saved success. [Another test](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/test/guards.test.ts#L46-L72) distinguished a denied message from a new one after unlock. I read those original tests, not reruns. Here we retry unfinished creation, not a completed refusal. Check how many times the wrapper invokes the Tool and whether the right caller gets the original typed failure before choosing a fallback.

[The original reader](../../packages/program/test/Reader.ts) checks once per execution of a shared Effect, but doesn't save individual reads. [The preference experiment](../remember-preview/README.md) saved the answers but put the check in page code. Its first checker missed a saved value returning before refusal. Move the order into one ordinary reader. Do not give it a callback that can run an initializer. Only the reader module should know the raw Tool.

Use two independently registered initializers in fixed order, preview then final, sharing exactly one Effect. Stop after position one, then after position two. Delete the file. Deny either position when both answers exist. Allow both and reopen. Repeat with the typed missing theme at each position, and once with equal successful results. I expect two file calls per journal. Every reached job asks for permission. On denial no result should cross from the raw Tool to the denied job, even if tea has looked it up. Check actual attempts, raw returns and failures, the class at the caller, both stages, complete journal and client output. Verify this before the next process starts.

Try duplicating a read, swallowing the failure, checking only inside execution, and returning an equivalent copy. This is an author-side library using the temporary packed host, not enforcement against arbitrary code. No Program or npm change.

## What happened

From the Lab root, run `sh experiments/tea-candidate/run --program`. It uses [the same temporary three-position package](../tea-candidate/program.md) as the preference example. Here only the first two positions are used. The test supplies a fresh sequence of permission decisions on each attempt. It does not authenticate callers. `sh check` stays on published dependencies.

| Saved preview | Saved final | Preview output | Final output |
| --- | --- | --- | --- |
| dark | `NoTheme` | dark | final default |
| `NoTheme` | light | preview default | light |
| dark | dark | dark | dark |

A missing theme is a declared error, not a denied request. The caller catches an actual `NoTheme` instance, including after a restart. The raw file marker isn't retained. `ReadDenied` stops creation instead of choosing a default.

Every row has a separate fenced journal. Each attempt uses a new process:

| Attempt | Result | File reader calls |
| --- | --- | ---: |
| Deny preview, no file | Neither job gets a theme | 0 |
| Allow preview, then stop | First result saved, preview staged | 1 |
| Allow preview, deny final | Preview uses its saved result | 0 |
| Allow both, then stop | Second result saved, both staged | 1 |
| Delete file and deny preview | Neither saved result reaches a job | 0 |
| Allow preview, deny final | Only preview gets its saved result | 0 |
| Allow both | Both jobs reconstruct their writes. Book opens. | 0 |
| Reopen with first check set to deny | Creation already finished. No job runs. | 0 |

The host may look up all saved answers before a permission check. The test observes the Tool inside the reader separately from that lookup and the file request. It checks exactly which initializer used a value or caught an error, and what final saw staged by preview before doing its own work. The parent checks the starting journal, actual saved data, application checkpoints, confirmation and journal before each output. Completed creation is not a continuing access check.

## Roadmap · 3 of 4: creation and recovery

The experimental reader keeps the order in one place without new Program syntax. This does not lift the ordinary host's one-call limit or address reordered jobs. The next useful comparison is a complete Notes author file and typed caller using the supported subset. Label what only works on packed tea separately. No product migration or release claim.

## What changes after this review?

The builder used Chief 2's two wrapper failures as controls. Independent review blocked the first revision because a control that didn't compile couldn't count as a runtime check. Keep the selective and early-return controls alongside the original type failure. Apply one patch per disposable copy with `git apply experiments/checked-reader/twice.patch`, then rerun the packed comparison.

- [Invoke twice](twice.patch): a second answer appears before the final job starts.
- [Type-only control: swallow every missing theme](swallow-types.patch): TypeScript rejects the caller's now-impossible `catchTag`. This did not test runtime behavior. [Swallow only this file's failure](selective.patch) still typechecks. The caller uses `dark` instead of catching `NoTheme`. The saved error alone looks right.
- [Check only inside execution](late.patch): the denied request itself becomes a saved answer. The first journal check rejects it. This run stops there, not at a later replay.
- [Consume a saved result early](early.patch): the journal and final denial agree, but the Tool returns `dark` before permission. The previous review's check catches it here, before independent review.
- [Copy the result](copy.patch): all three histories pass.

The first scratch compilation lacked `--allowImportingTsExtensions` for the separate reader module. The runner now includes it for these no-emit checks. Keep the typed and runtime controls separate. Do not infer that moving code to a library alone makes it correct.
