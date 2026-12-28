# Remember the preference, not permission

**The preference survived. The grant did not.** This author explicitly saves public settings as the first Tool answer. On every unfinished attempt the author checks permission before each theme, including a theme saved by an earlier process. This is one possible policy, not a proposal to save all decisions.

[Current one-read host](../../packages/program/src/internal/tool.ts) · [Author and reader](attempt.ts) · [Checks](check.mjs) · [Prediction](https://github.com/kamp-us/kalfa-lab/commit/b4bf22df52c3131b883f8646e9ba14e4503a62f3)

## Before the run

**Earlier work.** In Chief 2's [two previews](https://github.com/kamp-us/tea-fabrika/blob/beac982f0899d4f15fab05b24505ed04c0f9c082/lab/findings/v1/study/futures/two-futures/builder/replay.out.txt#L16-L23), rejecting a preview left zero notes but one request at the outside checker. [His refusal study](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/LOG.md#L177-L202) tested which operations an author can guard. I read both records, not reruns. Neither answers whether a saved preference can preserve the intended sequence without reviving a withdrawn grant. Count what reached each reader during refusal, even if the journal and eventual output are perfect.

[Our last experiment](../conditional-read/README.md) changed an ordinary setting during creation. The final page inherited preview's saved answer. [Our reader test](../../lab/reader/README.md) checked permission before each fresh read. The new case withdraws permission **after a durable answer exists**. An initializer must not consume that answer before checking again. The host may look it up internally. This is an author's rule for this example, not a system permission boundary.

Keep the three-position temporary package. Replace the first cover-only call with a public settings read that includes cover and preview choice. Author explicitly saves this choice for the unfinished book. The remaining two calls use the same theme Tool and input. Try both preview settings. After the settings save, flip the preference and deny the first theme call. Allow it, save its answer and stop again. Deny that saved call, then (with preview on) allow preview but deny final. Delete the settings file. Finish with permission restored, then reopen without files. A clean finish alone cannot show that denial worked.

I expect the original preference to control the page list. Recheck permission for each reached theme on every unfinished attempt, before consuming a saved value or reading fresh. No theme call on denial of the first role, no progress past a refused role, no repeated settings read. No reader calls during the completed reopen. Check the actual starting journal, attempts at the readers, per-role delivery, exact denial, saved outcomes, application, confirmation and journal before output. Try an unnecessary read on denial, a cached grant, a changed preference, and a valid copy. Keep the published one-read host unchanged.

## What the reader saw

Run `sh experiments/tea-candidate/run --program` from the Lab root. It runs both preview experiments against the [same temporary three-position Program](../tea-candidate/program.md). One fenced file journal per history, a fresh process for each row. The author chooses to retain the cover and preview flag together. The flag is not a grant. The test supplies a fresh permission decision per role. The permission check lives outside `ReadTheme.execute`, which does not run on a saved answer.

| Attempt | Preview originally on | Preview originally off |
| --- | --- | --- |
| Save preferences, stop | Read settings | Read settings |
| Flip preferences, deny first theme | No reads. Preview denied. | No reads. Final denied. |
| Allow first theme, stop | Read `dark` for preview | Read `dark` for final |
| Change file to `blue`, deny the saved theme | No reads. No theme returned. | No reads. No theme returned. |
| Allow saved preview, deny final | No reads. Preview got `dark`, final got nothing. | Not applicable |
| Delete settings, allow all | Preview recovers `dark`, final reads `blue` | Final recovers `dark` without reading |
| Delete theme, reopen | No reads. Same three pages. | No reads. Same two pages. |

All five denied attempts reached neither file reader. The host still looked up saved answers internally. That is different from delivering a theme to author code. The parent compared the actual starting records, reader requests, permission checks and returns, staged values, typed denials, saved answers, checkpoints, confirmation and both pre-output journals. The completed reopen checks creation only, not ongoing access to outputs.

## Roadmap · 3 of 4: creation and recovery

No change to the ordinary one-read host. This example keeps a branch stable with an ordinary Tool, without a new kind of key. It does not solve arbitrary changes to code or changing a preference on purpose. A decision remains before the full author and caller review: can we make the safe order easy to reuse without asking each author to remember it?

## What changes after this review?

Chief 2's earlier preview gave us one check: count actual reader requests before trusting a refusal. An [unnecessary read](extra.patch) fails even though the caller gets the expected denial. But a saved answer needs no reader at all. The independent reviewer flagged the gap and the builder reproduced it: [take the saved theme before checking permission](early.patch) and the [first checker](https://github.com/kamp-us/kalfa-lab/blob/d52f1a8e1c47152e9f2c0ac0d123c613fa71d3c6/experiments/remember-preview/check.mjs) passed both histories. The journal, refusal and file calls all looked right. Now the Effect itself records the returned value. The same change exposes `dark` before the denied check and fails. This observes the instrumented Effect, not arbitrary code that bypasses it.

To challenge the current checks, apply one patch at a time in a disposable copy, for example `git apply experiments/remember-preview/early.patch`, then run the packed comparison. [Sharing one grant](cached.patch) publishes a final result when final should be denied. [Rereading preferences](changed.patch) takes the changed branch. Both fail. [Copying settings](copy.patch) passes. An intermediate edit of the early control did not typecheck, so that run did not count. The corrected control typechecked and failed on the unexpected return.

Keep both observations: a request reaching a reader and a value reaching an initializer. Neither proves the other.
