# Kalfa Lab

## Changing fabsh

[Follow a CI handler through the code](packages/fabsh/README.md). `packages/fabsh/src/AST.ts` owns the nodes. Add grammar and cursor expectations in `packages/fabsh`, not a second parser in a caller. `lab/flow/fom/compile.ts` checks nodes against Program declarations and builds `Definition.ts`. The runtime executes definitions. Test a changed reading, a broken draft, the exact error location and the actual recipient. Run `sh packages/fabsh/run --challenge` and `sh packages/program/run --fom` separately from `sh check`.

## Check tea before implementation

Check `npm view @kampus/tea@latest version dist.integrity --prefer-online` before basing a new implementation on tea. Use the latest published npm release, pin it in the package and lockfile, and verify the packed consumer. Recheck recovery when upgrading. Keep historical comparisons pinned so their results can be replayed.

While the recovery release is pending, continue Program work against the [pinned, packed tea build](experiments/tea-candidate/program.md) with `sh experiments/tea-candidate/run --program`. Keep the published package as the baseline in `sh check`. Never treat a passing candidate as verification of the npm release. Test that release separately before switching.

## Check author conventions before writing a handler

Compare the proposed declaration and handler with the agreed author example, not just the nearest file. For domain failures use `Schema.TaggedError` and `return yield* new Unavailable()` or `return yield* new NotActive({ id })`. Before review, check the constructor at the call site and the actual error class on replay. A matching JSON tag alone misses a plain object. This convention does not turn ordinary tagged messages into errors.

Name frozen TypeScript copies `*.fixture.ts` so a reviewer can tell them apart from current examples in a diff. Preserve their contents. Link the current example first and label historical versions explicitly.

## Discover the API in the Lab first

Treat the product as prior work, not a dependency of the design. If borrowing an idea, bring the smallest useful example here, preserve attribution and cut it down before proposing an API. Start from the caller's promise. Remove one part at a time and show what actually breaks without it. Use the Lab packages for the runnable example. Keep historical product comparisons clearly separate. Migration is a later decision.

On the review card, say what we borrowed, what we removed, what still works in the Lab alone and what the remaining gap means for the author. A product adapter working does not show that the Lab API can do the job.

## Treat diagnostics as part of the language

For each language feature, show a real mistake beside a working example. What can a person or an agent conclude from the failure alone? Reuse `@kalfa/diagnostics` for structured reports. Keep the language's reason and source evidence, not a second report format. Check the code, roles and locations against the script, not against the wording or the compiler's own expected output. Move the offending expression and check again. Verify no work started on a rejected script.

When claiming a diagnostic helps someone repair a script, give a fresh reader the broken script and actual report without the answer. Keep their first attempt, including failures. Compare against the prior message on the same task. Check the explanation separately from what the repaired script delivers on success and refusal. Record the limits of the trial. A compiling edit alone isn't a repair. [Overnight example](lab/flow/fom/diagnostics/README.md).

## Keep demos with their experiments

Put a reusable demo in the experiment's `demo/` directory, for example `lab/diagnostics/locations/demo/`. Commit its source, build instructions and checks on the experiment PR. Link it from the experiment README. Keep dependencies and temporary builds disposable, not the demo a reviewer opens. Generate the local page inside `demo/`, ignore generated bundles and check it from a clean checkout. Share a link to the local page and a command to rebuild it. State what actually runs and what the example supplies. When a view flattens or hides information, let the reviewer inspect the underlying record too.

## Challenge each Program change

Use the [lab loop](lab/README.md) on each behavior change. Start with one real promise and the closest earlier failure. State what would beat the current test or disprove the proposed idea. Keep a valid alternative alongside the broken version. Compare at the same budget. Run `sh check` from the repo root. It includes the separate Save replay test that caught [misplaced recordings](lab/retros/first-six.md). Say which behavior the harness actually covers. An uncovered behavior is a gap, not a pass.

Close the PR description with the result, the smallest case worth keeping, what to discard and the next change it informs. Give the builder a normal regression test for confirmed behavior. Keep generators, scoring and speculative APIs in `lab/`. Never weaken an agreed check to land a fix. Review a change in intent separately. Ask `@cansirin` tea-specific questions on the relevant PR as the lab agent.

## Show the law beside the example

For a Program example PR, include the smallest executable promise an author can compose from ordinary helpers. Keep the claim separate from how you choose inputs and collect observations. Show the same law on a real call and a recording, or say what evidence is missing. Try removing each check and violating both at once. A runner that always checks the original combination should not pass. Keep experimental helpers in `lab/`, not in the Program declaration. [Notes example](lab/whole/laws.md).

## Give the builder and verifier the same promise, separately

For Lab behavior changes, including experimental builds, start two fresh agents in parallel before either sees the other's work. Give both the same caller example, agreed behavior (or labeled hypothesis), public types and observation points. Give the builder the baseline code. Give the verifier a separate folder with just the contract and dependencies, not the builder's code, tests, logs or conclusions. Ask for executable checks. Keep ordinary tests and code review too.

Freeze both submissions before sharing them. Run the unchanged checks on the proposed build, a valid alternative and deliberately broken versions. Check why each failed. Keep the original misses, what each side caught alone and the smallest useful case in the PR. Record setup failures or access to the other side's work as limitations, not independent passes. If a change already exists, label the exercise a retrospective check and withhold that change from the new agents.

[Why both checks matter](lab/tx/README.md#what-a-second-verifier-saw): one caught a lost increment. The other caught the wrong reply on restart.

## Own the gaps in the check

The builder owns follow-up. Don't wait for Umut or a reviewer to point out the next case. Within the agreed scope, reproduce misses, fix the check and improve the review process yourself. A change to the promise, a merge or work outside that scope still needs approval.

- Before testing, list what can change independently and what the caller should observe. Hold one thing fixed while changing another. Repeat after success as well as refusal. For example, after one notebook choice, try the same notebook on a different job **and** a different notebook on the same job.
- After a miss, name the mistaken rule that passed. Predict and try a different mistake that could pass for the same reason. Keep a valid alternative at the same budget. Check the outcome immediately. Record what escaped, what now catches it and what remains untested. A replay of the reported bug alone isn't enough.
- When inserting a step into a history, keep the original history too if that step can change the result. A failed lookup between two successful ones can clear a stale choice and hide a bug. Rerun a control that the original caught.
- Before recommending a merge and again before merging, check the current head, PR conversation, reviews and inline threads on GitHub. Follow up on new feedback yourself. If it changes the evidence, withdraw the recommendation, fix and recheck, then bring back the revised result. Don't treat silence as approval.

## Use the last review before the next one

Before each experiment, look for the closest original trial in Chief 2's earlier `lab/findings` work as well as this Lab. Read the relevant test or trace, not only a summary. Record what it already answered, what remains open and what changed in the new check. Include that comparison on the merge card. Distinguish reading a record from rerunning it. If there is no match or the source is unavailable, say so.

Before building or reviewing, name the closest miss, whose promise it tests, and a different case that could expose the same mistake. For existing work, record this before running the new check. For example, sorting note IDs hid swapped replies. Can switching two recordings give credit to the wrong experiment? For a second path through storage, list which failures were tested on that path, not just on its neighbor.

Before implementing a familiar interaction, cite the established pattern or Umut’s decision. Say which parts it leaves open. Don’t turn an example into a requirement. Before review, check what changed immediately, before the next action can hide a mistake. Vary which item is targeted, including a missing item when another one exists.

Include a short **Roadmap** update on every merge card. Check the current plan before recommending a merge. Give the step, what this PR changes for Program authors, what the checks now catch, and the next remaining question. Distinguish what works in a temporary build from what has landed. If the step didn't move, say so. Refresh the roadmap after each verified merge.

Every PR card ends with **What changes after this review?** Include this in the walkthrough and PR description, not just in a retrospective note.

- What did the last lesson catch or miss here? Name who caught each repeat: builder, reviewer, Umut or later.
- What will the builder do differently before the next review? Link the check or decision. Keep a runnable case for an agreed guarantee.
- Name the next different case and the observation that would show whether the change helped. Report that result on the next card. If untested, say so. A reminder or rerun of a known case is not evidence of improvement.

## One PR per independently reviewable experiment

Start with the question the PR should answer. Keep iterations on that PR until the experiment concludes. Open a new PR when a reviewer could accept or reject the next finding independently of the current one.

For example, reversing Save replies, removing the shared list and refusing a journal write all test whether each Save gets its own answer. They belong in the same runtime PR. How an author declares Save is a separate question, so it gets its own PR. Whether Find keeps a search private belongs in a new PR.

After each meaningful experiment result, update the relevant open lab PR, including failures and inconclusive runs. Push the smallest runnable example and refresh the PR description with the result, the replay command, and what still fails or remains untested. Verify the remote commit and links before reporting it as published. Keep the history of earlier results.

When the experiment concludes, record what to keep, revise or discard and why. Preserve failed attempts, rejected alternatives and any unanswered questions. A negative result can conclude an experiment. Merge the lab PR only after review and authorization. Once the merge is verified, start the next agreed task without waiting for another go-ahead. Pause for decisions, blockers, each merge and any live evaluation or spending. This does not grant publication or deployment permission.

Separate agreed behavior from the implementation under test. A passing experiment does not approve an API or ship a product fix. Product changes get a separate PR in `kamp-us/tea-fabrika` with their own tests and no dependency on this repo. Keep private notes, local paths, credentials and scratch output out of PRs. Do not publish product changes without authorization.
