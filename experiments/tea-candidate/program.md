# Can the packed tea build run the same Program callers?

**Yes, with two host changes.** On [tea `25e8ef0`](https://github.com/kamp-us/tea/commit/25e8ef0ab8107add016cba178af16db2126fe45b), the unchanged two-read caller got its original answers in all six runs. The first adapter still failed five existing Program tests. The revised adapter passed all 38 and three new tests. Neither change ships in the npm comparison.

[Current Program](../../packages/program/src/lab.ts) · [Candidate adapter](program.patch) · [Caller tests](notice.test.ts) · [Prediction](https://github.com/kamp-us/kalfa-lab/commit/ea8470b57129eed7266c1ebb9c686d79e4747339)

## Before the comparison

[The published-version experiment](../two-reads/README.md) kept the original first answer but built the final notebook from a reread. [The proposed tea change](https://github.com/kamp-us/tea/pull/1179) fixed the direct lookup test. That did not show that Program can use it.

A preliminary attempt on `25e8ef0` needed explicit recovery declarations for both handlers to compile. With repeat allowed for these harmless test cases, the second permission check refused as intended, but the caller saw an unresolved-delivery notice instead of `Denied`. This was a real mismatch before we reached either checkpoint case.

**Program's promise:** an initializer's typed refusal must reach its caller, including on an unfinished retry. A defect must stay a defect, even when it looks exactly like a declared error. The caller should not need to understand tea notices. Try the same error object through both channels. Never treat every notice as a typed refusal. Check the caller again after another restart, not just the first denial.

**Tea's promise:** both original answers must remain available. Use the unchanged [two-read caller and checks](../two-reads/check.mjs), including the caught mismatch at the second position, the pre-output journal and the physical read trace. The default and forced checkpoint cases should all return the originals with no extra reads. Also run the existing packed Program tests with the ordinary one-read guard on the same candidate. Reject an adaptation that merely hides the denial. Accept an equivalent way to preserve the original error.

Keep the published npm build and its failure record separate. Do not infer that a future release is this tarball. The test host uses repeat only for these examples; this is not a choice for arbitrary external writes.

## Run from the Lab root

```sh
sh check                                     # npm baseline, including the ordinary packed consumer
sh experiments/two-reads/run --reproduce      # pinned npm failure; requires history through PR 26
sh experiments/tea-candidate/run --program    # current Program, three packed builds, one pinned tea tarball
```

Node 26, pnpm 12 for Program, `gh` access to the tea archive and the upstream build's pnpm version. [The runner](run) checks out no branches. It downloads the exact archive, builds and packs tea, installs the tarball in a temporary consumer and compares its installed `dist` directory with the build. Both this tarball and npm say 0.44.0. A version string alone would be ambiguous.

[The Program comparison](program) builds three temporary copies of the current source with the same adapter. The ordinary copy runs the [same checks as npm](../../packages/program/check-consumer), the extra notice tests and the Save restart probes. The second adds the [PR 27 change](../two-reads/positions.patch) in isolation. The command checks the digests of that change, its caller and its parent checks. The third extends the same temporary change to [three calls](../three-reads/README.md) and compares [a changing preview setting](../conditional-read/README.md) with [a remembered preference and live permission](../remember-preview/README.md). It also runs [two initializers that share a checked read](../checked-reader/README.md). A failure in any build fails the command. No global installs or new dependencies in the checkout.

## What changed in the host

1. **A refused retry is still a refusal.** The new tea build tells the host when it still owes a delivery. The first try at adopting it surfaced that notice instead of the original `Denied`. The adapter keeps this attempt's Effect failure, matches it against the initialization notice and returns the original cause. A program defect stays a defect even when the object is a `Denied`. Nothing here retries a payment or treats a notice as permission to reread an arbitrary source.
2. **An applied import may still need confirmation.** With only the first change, [this build](https://github.com/kamp-us/kalfa-lab/commit/d0280ed70050ec8a53e963f67425f2a8186a3e2c) passed 6/6 two-read trials and **33/38** existing Program tests. Lost acknowledgement, interrupted application, lost application acknowledgement, interrupted confirmation and a reopened file import all left work outstanding. The new engine [does not hand out the returned answer again](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/internal/engine/loop.ts#L1340-L1362). Following [tea's import example](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/docs/how-to/import-once-with-a-saved-answer.md#L74-L149), the host waits for application. It checks that the notebook has initialized cells and the exact initialization delivery is still owed, then confirms it. This relies on one initialization at birth, one writer and no client until creation completes.

The second build passed **41/41**. In the extra tests, the same error object went through an ordinary refusal, a refused retry, a defect and another refused retry before a successful open. Neither the staged title nor the error was published by a refusal. In separate trials the host tried to confirm a recovered initialization, then either the write failed or its acknowledgement was lost. Both reported a storage failure. Two later opens returned the original title, with one recorded confirmation and no repeated initializer.

| First two results | npm 0.44.0 with checkpoint | Packed candidate with checkpoint |
| --- | --- | --- |
| dark, missing | light, missing | dark, missing |
| missing, dark | light, dark | missing, dark |

`missing` is the author's fallback for a real `NoTheme` error. Both default runs and the two extra mismatch histories returned the originals on both builds. The candidate also returned the originals on both forced checkpoints, without extra file reads. The observer checks checkpoint contents, individual lookups, the staged values, the full pre-output journal and the second open. These are short, fixed sequences. The package tests still enforce the one-read limit; the two-read test is separate. No general compatibility or migration claim.

## What changes after this review?

The last comparison caught an extra read that a final journal could hide. Here a perfect two-read score hid five failed restarts in the ordinary package. Keep running both callers and checking which kind of failure reaches them. Don't replace one with the other.

Independent review found a false pass. I checked that the import was applied inside the storage call that was supposed to fail. A failed assertion there also became `StoreFailed`. [Hide the application from that observation](hide-application.patch) on the rejected write: all three extra tests passed before the correction. Now the hook captures the records and the test checks them after `open` returns. The same broken observation fails, showing the missing `applied` entry. The actual journal was intact in this control.

Apply one patch at a time in a disposable checkout with `git apply --unidiff-zero experiments/tea-candidate/flatten-notice.patch`, then `sh experiments/tea-candidate/run --program`. [Treating defects as ordinary failures](flatten-notice.patch) failed two tests. [Skipping confirmation](omit-notice.patch) failed seven. [Combining the original cause with an empty one](equal-notice.patch) passed all 41. All three passed the six two-read cases.

Use the pinned build to keep developing. Next challenge: distinguish a retry of the second call from a third intentional call when all three inputs are identical. Separately verify the real npm release against the original failure and both Program callers. The pinned candidate is neither a release nor a promise about the final API.
