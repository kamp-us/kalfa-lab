# Can an agent propose a useful Save test?

## First result: the existing tests caught our first fault

The [prediction](prediction.md) was wrong. On the [original build](https://github.com/kamp-us/kalfa-lab/tree/02b09745c9d19c0a5faff7fc1f33175735a27dc4), replacing Save's stored reply with the `saved` event data passed the Save and Find comparisons. It did **not** pass the package suite. 18 tests passed and one failed. [The wrong-reply control](../../packages/program/test/consumer.test.ts) stores note 7 but deliberately returns 8. The planted change gave the caller 7, not the recorded reply 8. The command stopped before the process restart checks.

This disproves our prediction about that implementation. Keep the fault as a known check, not a new discovery. It still doesn't tell us what happens when no event exists.

```sh
tmp=$(mktemp -d)
git archive 02b09745c9d19c0a5faff7fc1f33175735a27dc4 lab packages/program examples/notes | tar -xf - -C "$tmp"
(cd "$tmp" && patch -p1 < - && sh lab/run && sh packages/program/run) < lab/eval/event.patch
# Expected: journal comparison control: wrong reply, 7 !== 8.
```
