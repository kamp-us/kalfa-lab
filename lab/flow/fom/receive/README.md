# Send a comment to Overnight

[Overnight](../../../../examples/overnight/configured/overnight.fab) exposes one operation. The first name is public. The second names the operation that supplies its input, reply and error types.

```fab
operations receive @pr:receive
```

In one terminal, choose a **fresh** private room and start its server. Use Node 26, pnpm 12, Git and `patch` from the repo root.

```sh
./fabsh --serve "$HOME/overnight-trial" examples/overnight/configured/overnight.fab
```

After `ready`, open a second terminal in the same checkout:

```sh
./fabsh --room "$HOME/overnight-trial"
```

At `fabsh>`:

```fab
overnight --repository kalfa-lab --intent "Fix startup bugs" --scope lab/flow as night
@night:receive --id 41 --url local/41 --revision abc --body "Fix this"
```

`true` is Feedback’s answer. It accepted the comment. The separate `on @pr#commented` handler calls Repair and then Checks. The patch text and check results are samples. No repository changes. Try addressing `@pr` directly or calling `@night:flag`. Neither is public. Repeat the first comment and you get a second submission, even with the same comment ID.

Close the prompt. From the shell, `./fabsh --answers "$HOME/overnight-trial" --all` looks up each original answer. Stop the server with Ctrl-C and rerun the same server command. The room remembers the job; don't start the script a second time. `./fabsh FILE [START]` still runs samples in a temporary directory. Its internal trace alone doesn't show which calls are public.

## Check the promise

`sh lab/flow/fom/composition/run --receive` runs three checks:

- [Two independent histories](compare.mjs) pause the real verifier inside its operation. A socket client must already have the answer before the test releases the verifier. Compare actual native attempts, saved events and verifier inputs. The alterations change recordings. Two live bugs escaped both histories: choosing Feedback by the public alias and always returning true.
- [Extra cases](check.mjs) cross the aliases and forward Watch’s `scan` as `check`. A path outside its directory must return false, also on lookup. Failing to save a start must leave no public operation.
- [Kill the server](crash.mjs) between Feedback saving the answer and the client receiving it. Reopen twice. Check send and lookup attempts separately from the journals. Expect one proposal and one verification, then a second of each for an intentional repeat.

`sh packages/program/run --fom` also checks a [different native refusal](../forward.test.mjs), `SoldOut`, through the public call and lookup. The [product’s earlier script input](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/os/src/Script.test.ts#L367-L414) checked the child inbox. The [earlier Lab example](../../../../experiments/brief-script/desk.fab) used that runner. Here the Lab runs the operation and returns the child’s actual answer, not a later event.

## Limits

One forwarded operation before the handlers, not a grouped operation body alongside handlers. The prompt supports named literal fields and fixed rooms. One trusted user, one job and one writer. The server writes the answer before processing the event, but later commands wait behind that work. No promise of concurrent processing or recovery from arbitrary side effects. Reopen needs intact local history and the original scripted dependencies. Public names do not grant permissions.
