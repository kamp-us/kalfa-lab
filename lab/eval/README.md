# Can an agent propose a useful Save test?

## First result: the existing tests caught our first fault

The [prediction](prediction.md) was wrong. On the [original build](https://github.com/kamp-us/kalfa-lab/tree/02b09745c9d19c0a5faff7fc1f33175735a27dc4), replacing Save's stored reply with the `saved` event data passed the Save and Find comparisons. It did **not** pass the package suite. 18 tests passed and one failed. [The wrong-reply control](../../packages/program/test/consumer.test.ts) stores note 7 but deliberately returns 8. The planted change gave the caller 7, not the recorded reply 8. The command stopped before the process restart checks.

This disproves our prediction about that implementation. Keep the fault as a known check, not a new discovery. It still doesn't tell us what happens when no event exists.

## Follow-up: require an event but keep the original reply

A different [planted change](gate.patch) stores a null answer when Save didn't emit `saved`, so the caller gets `ReplyUnreadable`. With an event, the caller gets the handler's own reply. The same original build passed 19/19 tests, both restart probes and both Lab comparisons with this fault. This is a hole in our tests, not a bug we found in Program.

[The ordinary regression](../../packages/program/test/consumer.test.ts) turns off both declarations. A and B each save milk. Reopen, then repeat A. The unchanged package returns 7, 8, 7 and has two journal calls, no events. The planted version fails on A (`ReplyUnreadable`), 19/20 tests pass. To reproduce both stages, use the commands below with `gate.patch` instead of `event.patch`, first on the original commit and then on this PR's head. Run the package suite before the new evaluation on the latter.

```sh
tmp=$(mktemp -d)
git archive 02b09745c9d19c0a5faff7fc1f33175735a27dc4 lab packages/program examples/notes | tar -xf - -C "$tmp"
(cd "$tmp" && patch -p1 < - && sh lab/run && sh packages/program/run) < lab/eval/event.patch
# Expected: journal comparison control: wrong reply, 7 !== 8.
```
