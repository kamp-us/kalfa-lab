# Both searches missed the same three faults

Keep the handwritten examples and the generated conflict after a rejected Save. Neither approach earned the right to replace the other. The useful change came from finding what neither varied: the spelling of a request ID.

## Round 1

[Prediction and inputs](https://github.com/kamp-us/kalfa-lab/commit/a13be6f085e9ba453c71e450528780ca23515da7) came before inspecting the independent cases. Each strategy got four fresh notebooks, three Save calls each, with one reopen before the third call. The generated cases cross first success or refusal with a retry or conflict. This is deterministic enumeration, not random search. The four examples adapt existing tests. They are not the full Program suite.

| Search | Known faults caught | Unseen faults caught | Valid versions rejected after correcting the key |
| --- | ---: | ---: | ---: |
| Handwritten examples | 3/4 | 0/3 | 0/2 |
| Generated retries | 3/4 | 0/3 | 0/2 |

The [known variants](controls.ts) came from the same author as the cases. A separate agent wrote [three unseen faults and a proposed harmless change](blind.ts) from the contract and Notes source without the cases. All three faults concern one failure family, treating different IDs as the same. These are changes to the route into a real packed Program, not three bugs found in Program. This sample says nothing about general detection rates or time saved by delegation.

- Both caught a wrong reply and saving `replacement` instead of `milk`. Checking just the ID or error tag missed the wrong text. Comparing the full reply and the second reader's list caught it.
- Only the examples tried two new requests for the same text before the reopen. A faulty route collapsed them into one Save.
- Only the generator tried a blank Save, a successful independent Save, then reuse of the blank request's ID with valid text. A faulty route created note 8 instead of returning `RequestConflict`.

## The key was wrong too

[The first run failed](https://github.com/kamp-us/kalfa-lab/commit/eeac620a6c2a6dc152fa2659d68696aa10191e4b). Both searches rejected the version labeled `equivalent`. It prefixed IDs internally and reported `save:a` instead of `a` on conflict. The existing [caller expectation](https://github.com/kamp-us/kalfa-lab/blob/d449367ec063fb1e9454fcddd3f2b9c11e410417/packages/program/test/consumer.test.ts#L134) requires the original ID. The list and error tag looked right.

Keep it as `leakedId`, outside both fault counts. [The corrected control](witnesses.ts) translates the error ID back. It and the original passed. No change to the original rules or cases. The initial 72 histories were unchanged. The corrected control added eight, and the separate regression cases added nine. Total: 89 histories, 267 calls. Replaying the recordings gave the same verdicts. Removing the third call from one recording produced `inconclusive` and a nonzero exit.

## What changed in the build

The [three witnesses](witnesses.ts) use `A` and `a`, `007` and `7`, and `job+1` and `job 1`. All expose the missing second note. They were chosen **after** scoring. They give neither strategy credit.

To check whether this mattered beyond the test wrappers, we planted one change in a disposable copy of [the host](https://github.com/kamp-us/kalfa-lab/blob/d449367ec063fb1e9454fcddd3f2b9c11e410417/packages/program/src/lab.ts): replace `action.submit ?? crypto.randomUUID()` with `action.submit?.replace(/^0+(?=\d+$)/, "") ?? crypto.randomUUID()`. The old package suite passed, including all 18 tests. Both original searches still missed it. The new witness failed on the second Save: expected 8, got 7. The [ordinary regression test](../../packages/program/test/consumer.test.ts) now catches it too. No runtime change was necessary.

Run `sh lab/run` from the repo root. Compare `--against 80e6b7a` with `--against d449367` to repeat the Save comparison before and after adding initializers. Observations matched byte for byte. This checks one host reopening an in-memory journal, not interruption, individual event delivery or a second process. The full package runner still covers its own cases.

## Cost

The first comparison needed 216 calls. The corrected comparison and follow-ups needed 267. Building, type-checking and recording that run took about 1.5 seconds with cached dependencies. The harness took about ten minutes to build and check, including one correction to the proposed answer key. This is not a measure of human review time. The first attempt at rerunning the ordinary suite on the altered package omitted the caller file and stopped before testing. The counts above use the complete rerun.

## What review changed about replay

In [the earlier Save review](https://github.com/kamp-us/kalfa-lab/pull/3), sorting two IDs hid which caller received which note. This time we asked if a recording could give credit to the wrong version. The original replay rejected a swap between different calls. It [accepted a swap](https://github.com/kamp-us/kalfa-lab/commit/2ce28e32b075a25fe327522a3a70b31c6c235c1b) between `examples/1/wrongReply` and `examples/1/foldCase`, which ran the same three calls. The handwritten score jumped from 0/3 to 1/3 unseen faults without running a single new Save.

`node --test lab/save/replay.test.mjs` now checks that an untouched replay matches the run and that both misplaced recordings are inconclusive. Each observation carries its trial and position. All 89 original histories matched after removing the new labels. Scores did not change. This catches misplaced records, not someone rewriting both labels and contents. Old unlabeled files must be replayed with the old harness.

## What the independent reviewer still caught

The swap check preserved *whose* answer this was. It didn't preserve whether Save succeeded. In a disposable copy of the host at `6c963ab`, we changed the last line of the call to `return answer.ok && !/^\d+$/.test(id) ? value : yield* Effect.fail(value)`. The Save still wrote the note but returned it as an error. The ordinary `007` test failed. The Lab ran green and wrote a byte-for-byte identical recording. This was a planted host change, not a bug found in the real host.

[The new checks failed first](https://github.com/kamp-us/kalfa-lab/commit/b098fd256328fa538985786326a00ece9873856e). Now the observer saves the actual Effect result tag. Returning a note as an error or an error as a success invalidates the evidence before scoring. The planted version fails the command with `regression/numericKeys/original: inconclusive`. It earns no detection credit. The reviewer also noticed that **any** different list could stand in for a missing second note. A replay with both notes in reverse order used to pass. The three collision cases now require exactly the first note at that step.

All 267 calls, replies and lists matched the earlier recording after removing the new metadata. No extra discoveries. Run `sh lab/run` and `node --test lab/save/replay.test.mjs` for the observer and replay checks. Recheck this distinction in later graders that flatten successful and failed replies.

Next review: if two readers see the same list, can we tell whose delivery we recorded? Don't assume this fix for Save answers that question.

## What to try next

The full reply caught `leakedId` when the list didn't. In these two searches the second reader did **not** add a distinct detection over full reply equality. Don't declare it universally necessary. For Find, try an implementation that returns the right private reply but changes the other reader's list briefly. That is where a better observer could earn its cost.
