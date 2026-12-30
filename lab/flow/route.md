# Did the edited file actually change who got the patch?

Two verifiers can both say `verified`. Edit only `@checks:verify` to `@second:verify`. Run the edited route and then the original. The [dispatch test](retained.test.mjs) expects one proposal to `second`, then one to `checks`, each with its own address. It substitutes a recorder for the Programs. The [process replay](overnight.test.mjs) uses the real local Programs with one fixed verifier. It checks handler inputs, the recovered answers, the finding and the flag.

```sh
sh packages/program/run --overnight     # replay the file
CHALLENGE_ROUTE=1 sh packages/program/run  # also try changed compilers
```

Use Node 26, pnpm 12 and `patch`. Set `VERBOSE=1` to see the failed assertions. Each column runs in a separate process per version. `pass` on a broken version is a miss. A crash, skipped test, false alarm or fault missed by every suite fails the challenge.

## Before the comparison

[Chief 2's earlier test](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-replace/fabsh.test.ts) checked how the reader classified each line, then called Notes by hand (read, not rerun). The [previous reader comparison](../fabsh/README.md) found that checking one listener missed changes to its neighbor. We reran the three original Overnight tests on `7887419`. All passed without a file. The new [file test](file.test.mjs) failed against that host: deleting the handler had no effect.

Prediction: the usual example would pass even if the host ignored the file, or the compiler remembered the first error class for a given tag. Vary the destination alone, keep the previous result and observe delivery. Require rejection before opening storage. Keep the old process exits and the same trusted patch.

A fresh builder and a blind verifier received the same example, checks, public types and dispatch interface. Only the builder had the existing code. A third agent provided [seven faults and a valid copy](challenge/controls.mjs) without seeing either suite. The coordinator added [three more faults](challenge/pair.mjs), then a fourth after scoring. Each initial suite had eight tests and at most 100 compiler calls. We froze them before comparing. The verifier wrote a separate follow-up without seeing the build, scores or faults.

## What failed first

- The builder passed 8/8 on the original and the copied route. It caught 9/10 faults. A separate harmless change that copied the incoming event data failed two tests: they required the same JavaScript object. Compare values at delivery. Keep identity checks for the declared schemas.
- The verifier passed 6/8 on both valid versions. The follow-up passed 2/3. The brief didn't say that an absent recipient leaves work pending, or that this host looks up the first answer again to reconstruct a later request. The tests expected a lookup while the recipient was away. Those runs cannot score the compiler. The [corrected verifier](blind.test.mjs) checks the wait, the return of the original recipient and the attempts after completion. The [follow-up](route-follow.test.mjs) keeps the same interruption and waits for the original. No runtime change.
- On the corrected comparison the [builder](builder.test.mjs) used 73 calls and caught 9/10. The verifier used 98 and caught 8/10. Both caught a stale error class. Only the builder caught one shared mutable route. Both missed `stickyThen`: a second valid verifier kept getting replaced by the first. The follow-up varied all eight endpoint choices one at a time in 19 calls across three tests. It caught both misses. The two-call dispatch test caught both too. All four suites accepted the copied route and, separately, copied event data.
- Would the same mistake on the refusal path escape? Both initial suites, once corrected, caught `stickyHandlerOperation`, which kept the previous handler operation when both were valid. This eleventh case came after the initial score.

A reviewer tried a parenthesized refusal handler. It worked but broke a test that removed the handler by matching its exact text. We reproduced that false alarm. The test now submits its own bad inputs, then restores the file. The [packed reader test](../../packages/fabsh/test/route.test.mjs) checks that legacy `read` and `hint` still reject the new example. The first focused replay also missed the Undo import that the full run had supplied. The runner now copies it explicitly.

A second independent reviewer caught a regression outside `sh check`. The legacy reader challenge ran the new package test through an adapter that exposed only `read` and `hint`. We reproduced the failure: zero calls and one error on the installed reader. The [adapter](../fabsh/subject.mjs) now forwards `parseRoute` unchanged. Run `sh packages/fabsh/run --challenge` separately when changing the reader exports. The broken route variants run in the flow challenge above.

## Can's two review cases

At `32c43a3`, [a compiler crash could get credit](https://github.com/kamp-us/kalfa-lab/pull/55#issuecomment-8207482673). We made a valid route throw `TypeError`. The builder reported six assertions and zero errors because `doesNotThrow` wrapped the exception. A `RangeError` on invalid input was even quieter: all eight tests passed. `assert.throws` had accepted the crash as a normal refusal.

The [wrapper](challenge/subject.mjs) now records unexpected throws before assertions see them. The [scorer](challenge/score.mjs) checks that record when each serial test finishes, even on a pass. The [regression](challenge/score.test.mjs) runs in `sh check`. A separate blind author supplied four crash cases, including a `TypeError` renamed to `Error` and throwing `undefined`. Both initial suites now report errors for all four and still catch a wrong refusal. A plain `Error` is the refusal signal in this experiment. The wrapper can't distinguish a defect thrown as a plain `Error` from a refusal.

[The file test could also pass without dispatch](https://github.com/kamp-us/kalfa-lab/pull/55#issuecomment-8207552127). We forced the host to call `verify` after checking the file. All 57 flow tests passed. The recorder varied the destination without the host. The host never had two valid destinations to choose from.

The [new test](file.test.mjs) adds `audit` only to a disposable copy of Checks. It runs `verify`, `audit`, then `verify` again with the same comment, patch and verdict, using fresh journals. It checks what the sender reported and which handler actually ran. It caught the fixed destination, a wrong handler with the correct send record, and a wrong send record with the correct handler. Copying the route still passed. A comment containing `@checks:verify` fooled the first edit by matching before the call. We reproduced that false alarm and now edit every occurrence.

## What changes after this review?

Keep the edited destination and observe the earlier route after the edit, as the last reader review suggested. Drop object identity for data. Next, when field selection exists, change one source field to another of the same type and compare the delivered value while holding the verdict fixed. No evidence yet for that case, general scripts, replacing live Programs or human learnability.
