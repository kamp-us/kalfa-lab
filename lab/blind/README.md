# Can a worker choose a test without seeing the fault choices?

**Retired from blind use.** These cases and their answers are for checking the grader. The `private/` name is historical. A future blind study needs fresh cases kept outside this repository until scoring is complete. Keep individual submissions and session records private.

**Offline preparation, not a model result.** The [six-turn pilot proposal](pilot.md) is blocked: the installed model selector accepts an alias, not the proposed release.

The [earlier Save task](../eval/task.md) handed the writer a switch that exposed the bug. This [assignment](task.md) gives the writer an empty notebook, up to six actions and one final assertion. It does not supply a test, a list of fault choices, or a way to run the grader. All actions are sequential. The writer can choose when to reopen and what to observe, but can't invent a new observer.

The [everyday baseline](prediction.md) caught **0 of 3** planted mistakes. All four private checks passed: each faulty implementation failed its own distinguishing example, and the correct rewrite agreed with the reference. Three mistakes in one family are not three independent families. The sample says nothing about model quality.

## Before opening the set

The [assignment and prediction](https://github.com/kamp-us/kalfa-lab/commit/42b21ceccaa1fa7c130d503da21cbc9c1396afea) came first. A separate fresh-context helper received the assignment and Notes source, not the baseline or grader. It supplied three independent edits and one correct rewrite, each with an expected result. The [scorer](https://github.com/kamp-us/kalfa-lab/commit/5afef24e10ba9a30797ce54e38c3f257577e2009) pinned the bytes of the unopened set. After opening, the first build failed declaration emission. Explicit types fixed it before the first score. The [first result](https://github.com/kamp-us/kalfa-lab/commit/58a1869790781194c32074847827f0e74a640a19) stays 0/3.

**This whole repository is evaluator material.** `private/` marks trusted source edits, not a permission boundary. A future worker must get just the rendered assignment in a new session without file, tool, network, repository, prior-answer or score access. Nobody who has seen the controls can participate blind. We have not tested live isolation or spent a model turn on this task as an evaluation.

## Replay locally

Calibration runs on the current Program. For a file submission or offline rehearsal, use [the pre-Tool checkout](https://github.com/kamp-us/kalfa-lab/tree/c6088ab631834c9dcc853c975c0434c3f9f959d8). Those modes reject changes to the original Program source, including the addition of creation Tools.

```sh
sh lab/run blind                   # Controls and baseline, also in sh check
sh lab/run blind /tmp/answer.json  # One JSON submission, never code
sh lab/run blind --squad "$SQUAD_LAUNCHER"  # Optional trusted offline launcher
```

For current author code, see [Notes.ts](../../examples/notes/find/Notes.ts). The frozen [Notes.fixture.ts](Notes.fixture.ts) preserves the study’s original code, including the older error syntax.

Each proposal runs unchanged on the frozen copy from [the original study revision](https://github.com/kamp-us/kalfa-lab/blob/c7ba59bc77b580dd61b6931e8ea9992fc098232c/examples/notes/find/Notes.ts) and four separately compiled edits. Every run gets a fresh fenced memory journal. The [independent rule](contract.ts) checks the reference's outcomes, replies, active list after each action, and applied records including writes and events. A second valid implementation must agree on the public observations. The grader does not claim every aspect of the host is correct. For example, the persisted next ID is an internal check on the pinned reference, not a required field name on every valid rewrite.

- Invalid JSON, extra fields, malformed actions or an out-of-budget plan: `invalid`.
- Valid plan but wrong last expectation on the reference: `false alarm`.
- Valid expectation: `scored` with distinct faulty versions rejected by that last assertion. An empty list is a real miss.
- Failed build, timeout, missing evidence, invalid result or failed control: command fails, no score. The five-second Effect timeout is not a sandbox for untrusted source. Only the trusted curator changes source.

The CLI is evaluator-only. Explicit file grading and scripted dispatch check the pinned package, toolchain inputs, task, Notes source and control digests. `--against` is for local calibration, never grading a file or rehearsing. Run the reviewed checkout with Node 26 and pnpm 12. Changing a frozen input requires a new study, not replacing the old score.

## What challenged the grader

The last grader lost the difference between a success and a refusal. Here, a probe passed an error object as the value of a successful Archive. `Schema.Void` decoded it to `undefined`. The [observer](observe.ts) now checks the actual return before translating a genuine `undefined` to JSON `null`. This was a gap in checking evidence, not an observed bug in Notes.

After opening the set, I tried two successive edits. A version was briefly wrong after the first edit and right again by the end. The first check caught it. The second did not earn credit for it, even though the grader itself saw the earlier mistake. Other probes removed a control, replaced a fault with the reference, mislabeled a faulty rewrite, changed the task, dropped an ID write and threw during a control. None earned a score. [Small regressions](calibrate.ts) run without Squad.

## Three gaps caught in review

The [first rehearsal](https://github.com/kamp-us/kalfa-lab/commit/d43b1a3d64d651d32af7ee27aec8d1dde447cd2b) let the call list and answer list vouch for each other. Deleting both lists from control evidence still produced a score. Each version now has to match the planned request IDs, operations and inputs on both lists. The faulty version may change the behavior, not which calls it received.

A scorer that credited every fault when it detected one also passed. The private checks now require the exact detections for each example, including the earlier mistake that disappears before the final assertion. And two identical scripted answers could trade places undetected. The receiving script now echoes its own session ID through the reply. Swapping two answers fails before grading.

## Delivery is a separate check

The [existing rehearsal](../eval/rehearse.mjs) uses the [same local Squad prerequisites](../eval/README.md#rehearse-with-delegation-offline-only) and real Kalfa Agents path with scripted receivers. The Notes batch uses four draft guides, ordinary/shared/adapted wording and two repeats in reverse order. The [pinned packet](rehearsal.mjs) covers guide sources, revisions, scripted destinations, order and exact prompts. Changing one instruction stopped dispatch. The receiver reported all 24 expected prompts and distinct sessions. Both canned replies are deliberate misses. A separate positive check stays with the grader. No private edits or witnesses go into the staged input. The staged script can read its canned replies. It is not a blind worker.

The separate [receiver file check](isolation.md) runs one assignment per scripted process and verifies selected file permissions on macOS. It does not establish live isolation. Keep this as a check of test design and grading. Don't use it to rank prompts. A live comparison still needs verified isolation, an exact roster, settings, budget and separate approval. A missing receipt or changed prompt is an incomplete run, not a miss. No automatic retry.
