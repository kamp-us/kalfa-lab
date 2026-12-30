# How we challenge a change

The [Save experiment](save/results.md) missed three faults. One reduced to two calls: save `milk` as `007`, then save `milk` as `7`. Both calls must create notes. A version that treated IDs as numbers returned the same note twice. [That example now runs in the ordinary package suite](../packages/program/test/consumer.test.ts). The research code stays here.

Run `sh check` from the repo root before review. It runs the packages' tests, the Lab comparisons and the separate [Save replay test](save/replay.test.mjs) in order. It stops at the first failure. For a faster check while editing, run one part:

```sh
# From the repo root with Node 26 and pnpm 12
sh packages/program/run   # Does Program still work?
sh packages/program/run --diagnostics  # Show real reports and replay attempted repairs
sh packages/program/run --overnight  # Run lab/flow/overnight.fab, including three process exits
sh packages/fabsh/run     # Can a fresh consumer read scripts and request cursor hints?
sh lab/run                # Creation, Desk, Save, Search and the offline grader checks
sh lab/run create         # Lose A’s creation reply, create B, then retry A
sh lab/run desk           # Handwritten Undo and the library on the same Desk
sh lab/run eval           # Just the Save test grader, no model calls
sh lab/run blind          # Check the Notes controls, no model calls
sh lab/run find           # Just Find, Archive and the second reader
```

For language work, pair a working script with a real mistake. Check the report against the file and the first repair against the receiving Program. In the [Overnight trial](flow/fom/diagnostics/README.md), the right-looking flag could reach the wrong notebook. Keep an agent's first explanation separate from the behavior of its edit. [Review rule](../AGENTS.md#treat-diagnostics-as-part-of-the-language).

A green lab run means the expected controls worked, not that every search found every fault. `no difference` on a broken version is a miss. `inconclusive` means the runner couldn't tell. Missing evidence, a failed control or an unexpected difference on the real package makes the command fail. Today this covers Save, Find, Archive and reopening. Reader delivery is simulated, not an installed room.

The Find experiment keeps its historical name and command. The Notes operation is `search({ text })`: it returns a list of matches, not a single note.

[Tool recovery](recovery/README.md) interrupts Repair before and after simulated paid work, including a second interruption on restart. It runs inside `sh packages/program/run` without changing the package.

The [fabsh reader comparison](fabsh/README.md) is separate from the Program reader experiments. Run `sh packages/fabsh/run --challenge` to see what each suite missed. The ordinary check exercises the installed reader, not the deliberately broken versions.

## One change, one research question

1. **Pick the promise together.** Start with caller code and an observable outcome. Who can tell if it breaks? If two different outcomes both fit the wording, bring back that example for a decision. Don't let a test decide it by accident.
2. **Try to beat the simplest check.** Before seeing the new faults, commit the prediction, baseline, budget and what would change the decision. Borrow a specific idea from the research. Change just the inputs, the check or the implementation in each comparison. Have someone else supply a plausible fault and a harmless rewrite. They can be a person or an agent.
3. **Run both on the same build.** Count distinct faults caught, misses, false alarms and incomplete observations. Compare the work too: calls, elapsed time, extra code and human corrections. Keep the first score even if the answer key turns out to be wrong.
4. **Send the smallest useful case back.** If the package broke an agreed promise, fix it and add an ordinary test. If the test missed it, improve the input, observer or rule that failed. If intent is unclear, keep it as a question. Treat old misses as regression cases, not new discoveries. A negative result can retire an idea.
5. **Remove what didn't help.** No research helper in Program. Keep new code local until a second real feature needs it. Extract only what the two features actually share. End the PR with one sentence: *We kept ___ because ___, dropped ___, and the next change will test ___.* The next PR starts there.

**[Find result](find/README.md).** Even a list of every distinct view missed a note disappearing before Archive. Compare changes relative to the edit. Keep the ordinary check for false events too: the list alone missed those. Next, try a stale Undo button after another edit. Does it undo the edit it named or simply the latest one?

[Save test grader](eval/README.md). A planted version that needed an event before delivering the handler's answer passed 19 package tests. The test without events caught it. Handwritten cases calibrate the grader, not a model. The optional Delegation rehearsal uses scripted replies only.

[Replay the Notes evaluation](blind/README.md). A worker chooses a sequence and a last result to check. The everyday example caught 0/3 planted mistakes. That's a baseline, not a worker score. Use fresh, unseen cases for future blind studies.

[Desk Undo](desk/README.md). Offer Undo on the message for a specific Archive. Two notes have the same text. Click both actions in either order, then try an old button after archiving the same note again.

[Creation retry](create/README.md). The caller and host both restart. Counting imports alone cannot tell whether a retry opened the wrong notebook. Save through the returned client and locate that edit in the journals.

[Import permission](permission/README.md). The same pending notebook can mean no reads or two. Compare the file reader and the log after each refusal. Runs with `sh packages/program/run`.

[Two callers of one reader](reader/README.md). Stop between jobs, then after tea saves the import. Check every read and both outputs on restart. Runs with `sh packages/program/run`.

[What can a failed Save leave behind?](tx/README.md) Count the attempt but roll back the edit with `Effect.tx`. Run `sh lab/tx/run` separately to compare the current package with a disposable build.

[Verify two old Saves](history/README.md). Inspect a file journal after Notes exits. Swapping replies and events together fools a check that only compares those two. The caller's receipts catch it. Runs with `sh packages/program/run`.

## Reproduce a run

```sh
dir=$(mktemp -d)
sh lab/run --record "$dir/save.json"
sh lab/run --replay "$dir/save.json"
sh lab/run --against d449367ec063fb1e9454fcddd3f2b9c11e410417
node --test lab/save/replay.test.mjs  # Can misfiled results get credit?
```

`--record` and `--replay` apply only to Save. Find checks every pair again after a JSON round trip during the run. `--record` creates a new file. `--replay` checks recorded observations without running Save. Recordings are for local diagnosis, not authenticated evidence. Don't commit scratch recordings. Keep small witnesses as code. Use the same harness revision for recording and replay.

To review a new implementation, run `--against <candidate-commit>` from a **clean checkout of the reference revision**. It takes the candidate's package source, manifest and TypeScript config from local Git. The checks, Notes author file and frozen dependencies come from the reference checkout. A dependency change may need a separate comparison. Use trusted revisions only. This keeps a candidate's edits to its tests out of the comparison. It is not a sandbox or a merge rule.

An observation must identify its trial, position and whether Save succeeded or failed. Use the old revision for older recordings; don't guess missing fields.

## Where the code lives

[Inputs](save/cases.ts) choose the calls. [The observer](save/observe.ts) opens the packed package, records actual replies and reads the list from a second client. [Rules](save/rules.ts) describe the expected history without importing the implementation. [Compare](compare.ts) checks evidence before grading. [The runner](save/run.ts) knows which version is supposed to fail. The checks don't.

For another behavior, start in its own folder. Reuse the pack step and comparison where they fit. Don't force three Save calls or this report format on the next experiment. Keep each scored round fixed. Never let an experiment silently replace an approved expectation.
