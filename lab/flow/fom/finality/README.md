# Finish one run without stopping its caller

[Follow](../../../../examples/overnight/configured/follow.fab) calls [Once](../../../../examples/overnight/configured/once.fab). Once accepts a comment, asks Repair for a proposal and checks it. Only after the check does it emit `reviewed!`. Follow records the result in a separate Feedback instance. Follow also makes `reviewed` public, **without** ending itself.

```fab
events reviewed! { commentId, evidence }
```

The declaration names the fields. The last two arrows in the successful handler supply the data and end this run:

```fab
-> { commentId: $comment.id, evidence: .evidence }
-> #reviewed!
```

Remove both `!` marks to keep accepting comments. Removing only the second gives `#reviewed does not match reviewed! Emit #reviewed! here.` No arrow may follow an emission. A refusal path that only calls `@pr:flag` doesn't emit the final event.

## Try it

Use Node 26, pnpm 12, Git and `patch`. In one terminal at the checkout root, choose a fresh directory:

```sh
./fabsh --serve "$HOME/once-trial" examples/overnight/configured/follow.fab
```

After `ready`, run `./fabsh --room "$HOME/once-trial"` in a second terminal. At `fabsh>` enter:

```fab
follow as desk
@desk:submit --id 41 --url local/41 --revision abc --body "Fix this"
@desk:submit --id 42 --url local/42 --revision xyz --body "Check again"
```

`true` means Feedback accepted 41. It isn't the check result. The room finishes the handler before processing the next line. The call for 42 never reaches Feedback because Once has ended. Restarting this room does not start a fresh instance. Even identical text submitted again is a new call, not an answer lookup. Stop and restart the server with the same command. In the other shell run:

```sh
./fabsh --answers "$HOME/once-trial" --all
./fabsh --history "$HOME/once-trial" '@desk#reviewed'
```

You get the original answer and one event with `commentId: "41"` and `evidence: "sample check"`. Try the ordinary version in a **new** directory. The Lab still supplies sample patch and check results. It doesn't merge commits or run a repository here.

## What can break

Run `sh lab/flow/fom/composition/run --finality`. The [process cut](crash.mjs) kills the server immediately before and after the final event write. Before the write, recovery looks up the original verification. After it, the parent still receives the saved event. Two reopens leave one parent record and no new child send. The event and handler completion share one write, not two files that can disagree.

Both [independent](builder.mjs) [checks](blind.mjs) initially crashed when a repeat lost a native attempt. That earned no credit. Checking for a missing ID explicitly caught it. Both missed live code hardcoding the sample evidence, always choosing the first child's history, or dropping the ended check for a grouped caller. [Extra checks](check.mjs) change the mapping, trigger a second child from the first child's ending, inspect which event was forwarded, and try a caller that doesn't subscribe. A copy with unchanged data passed. `sh packages/program/run --fom` also checks reversed input order and declaration mistakes.

The earlier [Lab experiment](../endings/README.md) used a custom parser and local host. [An earlier ticker](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/candidates/tree/test/kernel.test.ts#L46-L71) retained old answers after ending. [The product’s landing script](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/.kalfa/etc/check_after_land.fab#L8-L21) keeps checking a commit after its child finishes. This Lab uses the existing persistent prompt and typed calls, not the product runner.

One trusted writer, fixed rooms, one declared event with inferred record fields, emission at the end of a successful handler, and intact storage. No general scheduling, termination of native processes, forced cancellation of work already in progress, or new Program error type. A late prompt submission is rejected before admission, not confused with losing an answer.
