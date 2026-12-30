# Can a wrapper leave out the listener?

[The caller](caller.fab) wants a rehearsal for request 41, then a normal watch for 42. [The wrapper](watch_request.fab) passes the request number to `watch`. It doesn't know about the sandbox or repeat `use @changes`.

```fab
from . use local_listener, watch_request

local_listener as sandbox
watch_request --request 41 with { changes: @sandbox } as trial
watch_request --request 42 as normal
```

```fab
from . use watch

args --request
watch --request $request as w
```

Run `sh packages/fabsh/run` from the repo root for the ordinary tests, including the [file replay](example.test.mjs). Add `--watch-request` to challenge the checks. Node 26 and pnpm 12. [Promise, prior work and prediction](prediction.md).

## What's real?

The packed `@kalfa/fabsh` reader reads both files. The [study](study.ts) uses its parsed lines to check the connections. A TypeScript map supplies the scripts and the declarations for the two native parts. `watch` needs `watch_reviews` from `changes`. The sandbox offers that operation and `watch_pushes`. The project supplies the listener for any remaining use. Each listener is a local callback, not a running Kalfa service. The callbacks return no information about who handled the request.

The caller can inspect a requirement for each path before running. `trial > w` has a local choice. `normal > w` still needs a project listener. If the sandbox offers only pushes, the file should be refused even with a working project listener. If only the project listener is inadequate, even the valid rehearsal should not start as part of that job.

The [law](watch.laws.mjs) compares actual sends and listener entries separately against expected calls. Run it on the live record and on its JSON copy. Switch just the recipients, duplicate one send, then break both records. Missing evidence is inconclusive. A known contradiction still fails. Two correct totals alone cannot tell who received 41.

## What happened

The sandbox recorded 41 and the project listener recorded 42. Moving `with` to the other line swapped the two receivers. Changing the inner operation from `watch_reviews` to `watch_pushes` changed both calls without editing the wrapper. The broken sandbox now gives `Local listener @sandbox cannot provide changes.watch_reviews at trial > w`. Removing just that call let the normal watch run alone.

Three agents worked in separate folders from the same promise. Only the builder had the reader. The verifier and fault author did not see the build or each other's work. [First submissions](https://github.com/kamp-us/kalfa-lab/tree/4793b170425c985f1d31229abd2cd9cb111a8b79/lab/watch-request) were frozen before the comparison. The builder's local check used the package's own build. The comparison and replay used the packed reader. No copying of product implementation.

| Frozen suite | Tests | Inspections / runs on good build | Caught out of 8 faults | False alarms on original or copy |
| --- | ---: | ---: | ---: | ---: |
| Builder | 8 | 36 / 23 | 8 | 0 |
| Blind | 8 | 36 / 11 | 7 | 0 |

Both caught a choice spreading to a sibling, a local listener serving the wrong operation, requirements lost at depth three, an unrelated local name capturing a call, delivery to the first local listener, dropped repeated work and a stale receiver on a second run. Only the builder caught a project listener accepted for two operations when it offered just one. The blind test for refusal needed only one project operation on that role. Equal caps did not mean equal use of the run budget. The separate two file tests caught just two of the eight faults. `pass` on a fault means a miss. `VERBOSE=1` prints the failed checks.

**Follow-up, not added to either score.** Could checking one sibling hide a bad match on a different sibling? All 18 tests accepted [that ninth mistake](challenge/siblings.mjs). The [new test](follow.test.mjs) keeps the request number and role fixed across three calls and removes one offered operation at a time. It reverses the order and repeats after success and refusal. The first draft of this test forgot to run the success case and failed on the original; no credit. With that fixed, it caught both partial checks and accepted both good builds. The production of these bad decisions was simulated. No actual wrong delivery was observed on the original.

One fresh agent saw just the scripts and a description of the leaf's need. It predicted both choices and no fallback but marked inheritance as a guess. No human learnability test.

## After review

[Can spotted the other path](https://github.com/kamp-us/kalfa-lab/pull/59#issuecomment-8213799949). A local listener is checked during inspection. A project listener is checked when the job starts. In a scratch copy, we skipped the local offer check whenever another root call had already used the same provider and role. All 19 tests still passed. With the [local case](follow.test.mjs) added, only that test failed on the broken copy. It binds all three calls to the sandbox, drops each operation separately, reverses the order and checks delivery on the complete listener. This manual check is separate from the nine automated faults above. The original implementation was already checking each local use.

[Two listeners can share the name `changes`](https://github.com/kamp-us/kalfa-lab/pull/59#issuecomment-8213849140). Errors now name the project or local listener. [A declaration after its use](https://github.com/kamp-us/kalfa-lab/pull/59#issuecomment-8213889674) now says `Start @changes before trial`. A missing name or a step that isn't a listener gets a different error. Both diagnostic tests failed on the earlier wording.

## Limits

One trusted directory of small, acyclic scripts. The caller can start listeners and bind them to consumers. Wrappers forward one positive integer through named starts. Only the caller makes explicit choices in this study. Each operation name stands for a fixed contract. This does not compare arbitrary schemas, prove a provider tells the truth, run native Program handlers or check permissions, restarts, delivery over a network or replacement. No GitHub calls, new language syntax or package API.
