# Call Overnight from another script

[Review](../../../../examples/overnight/configured/review.fab) starts two instances of [Overnight](../../../../examples/overnight/configured/overnight.fab). One works on `src`, one on `docs`. The caller picks a recipient by name. Neither caller nor Review needs to know about Feedback, Repair or Checks.

With Node 26, pnpm 12, Git and `patch`, run from the checkout in one terminal with a fresh room:

```sh
./fabsh --serve "$HOME/review-trial" examples/overnight/configured/review.fab
```

After `ready`, run `./fabsh --room "$HOME/review-trial"` in a second terminal. At `fabsh>`:

```fab
review as desk
@desk:submit --id 41 --url local/41 --revision abc --body "Fix this"
```

`true` means Feedback accepted comment 41. Overnight handles the comment privately. It calls [scripted Repair](../../../../examples/overnight/configured/programs/repair.fab), then Checks. The patch and verification result are samples. There are no repository edits. Stop and restart the server with the same command. `./fabsh --answers "$HOME/review-trial" --all` looks up the original reply. Repeating the comment creates a new request.

Change `@night:receive` to `@day:receive` in Review and start a **fresh** room. Same answer, different scope. A typo like `@night:recieve` points at the call in Review. A private address such as `@pr:receive` isn't available to Review or the prompt.

## What proves the difference?

Run `sh lab/flow/fom/composition/run --nested`. This uses the packed Lab consumer, not the installed room.

- [Independent histories](compare.mjs) check actual sends, lookups and journal entries. Both selected `src` even when switching recipients. Live code that always supplied `src` passed, as did code that chose a recipient by the caller’s name. An unchanged copy of the settings also passed.
- [Extra checks](check.mjs) change the destination without changing the caller, vary the scope independently and call both children from one operation. Both children must run their own handlers for comments 41 and 42 across restart. A previously saved parent keeps its original text. Changed child code and a missing Feedback notebook block reopening.
- [Interruptions](crash.mjs) hold verification open while checking the actual socket reply. A separate run kills the server after Feedback commits, before delivery. Two reopens must see one repair, one verification and no extra send. [A different receiver](../forward.test.mjs) also checks `false` and a typed refusal with `sh packages/program/run --fom`.

## Limits

The [room](../demo/main.mjs) explicitly offers Overnight, not arbitrary files. This uses the persistent prompt, not a one-shot sample command. One grouped operation in the parent, one forwarded operation and private handlers in the child. No general recursion, child event exports, access policy or scheduling guarantee. A single writer drains private handlers after replying. Lookup follows the saved final request. It cannot replay an interrupted chain of arbitrary side effects.

[Land](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/.kalfa/packs/fabrika/land.fab#L11-L26) called a running [child script](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/.kalfa/packs/fabrika/work/build_change.fab#L8-L28) through public inputs. This Lab example uses its own typed operation replies, not the product runner or inferred replies from later events.
