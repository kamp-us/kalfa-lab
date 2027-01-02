# Kalfa Lab

How can humans and agents build the software they intended to build, with increasingly shorter feedback loops, without sacrificing quality?

[One PR per independently reviewable experiment](AGENTS.md#one-pr-per-independently-reviewable-experiment). Keep each attempt and its result on that PR so the next reader can see what changed our minds.

To review how we worked, ask for a [retro](.agents/skills/retro/SKILL.md) and name a session or set of PRs. [First six reviews: what can we delegate?](lab/retros/first-six.md)

## Try fabsh

[Trace one CI handler from text to execution](packages/fabsh/README.md). The [AST](packages/fabsh/src/AST.ts) defines the nodes you write. The [compiler](lab/flow/fom/compile.ts) checks them and produces a [Definition](lab/flow/fom/Definition.ts). Print the tree with `sh packages/fabsh/run --ast examples/ci/ci.fab`.

From the repository root with Node 26, pnpm 12, Git and `patch`:

```sh
./fabsh examples/ci/ci.fab
./fabsh examples/overnight/overnight.fab
./fabsh examples/remind/remind.fab
```

Start with CI. A passes, but the newer commit B fails and stays failed when the simulated PR reopens. [Try an edit in each example](examples/README.md) and see what changes.

## What you can replay

[Which flow heard this Save?](lab/flow/fom/listeners/README.md) Run `sh packages/program/run --listeners` to compare a shared connection, an independent listener and a restart with one reply missing.

[Which reply is missing?](lab/flow/fom/explain/README.md) Run `sh packages/program/run --explain` to see the same draft wait on Notes and then its editor. The replay prints source lines and structured evidence from the caller's saved state.

[Check a Save after `@mine` moves](lab/flow/fom/original/README.md). Run `sh packages/program/run --original` to restart a prompt, an agent caller and a draft script without resending the original Save.

[Read two successful Saves, a refusal and an unanswered request together](lab/history/mixed.md). Run `sh packages/program/run --history` to inspect the notebook after close and challenge the reader with broken versions.

[Report a typed error without the product](packages/diagnostics/README.md). An author can name the declaration and handler behind one error. A generic command keeps both locations without importing the author’s code. [Try the demo](lab/diagnostics/locations/demo/README.md) with `sh packages/diagnostics/run --demo` or [challenge the packed consumer](lab/diagnostics/locations/README.md) separately from the compiler.

[Read an existing fabsh script without the product](packages/fabsh/README.md). The packed reader keeps the text, positions and errors while you edit. [Challenge the checks](lab/fabsh/README.md) with two listeners for the same event and an edit that changes only the revision.

The [Notes evaluation](lab/blind/README.md) includes the answers so anyone can check the scoring. These cases are examples now. A new blind study needs new cases that participants haven't seen.

The historical comparisons include material from [Kalfa Program](notices/kalfa-program-LICENSE) and [tea](notices/tea-LICENSE). The [retro skill](.agents/skills/retro/SKILL.md) adapts [Matt Pocock's work](.agents/skills/UPSTREAM-mattpocock-skills-LICENSE). These notices apply to the respective sources, not to the Lab as a whole.

## Challenge the tests

Run `sh check` from the repo root with Node 26 and pnpm 12. It runs the Program, Diagnostics and fabsh packages, the Lab comparisons and the Save replay test, stopping at the first failure.

[How a miss becomes an ordinary test](lab/README.md) · [Save: generated vs handwritten cases](lab/save/results.md) · [Search: when did a note disappear?](lab/find/README.md)

## Program meets fabsh

[Start a local room and type commands](lab/flow/fom/prompt/README.md). Start Remind in one prompt, close it, then save a note in another. Neither prompt owns the running script.

[Run a `.fab` file](examples/overnight/README.md) with `./fabsh examples/overnight/overnight.fab`. Edit a call or switch to Remind without changing the runner. The Lab supplies a temporary room and sample inputs.

[Which notebook gets a waiting Save?](lab/names/README.md) `sh packages/program/run --names` checks a shared name with two people and with a person and an agent. The first two replies match even if the requests reach the wrong notebooks.

[Can an agent fix the right `$proposal`?](lab/flow/fom/diagnostics/README.md) `sh packages/program/run --diagnostics` prints real file-checker reports and replays first attempts against the receiving Programs.

[Which comment needs a decision?](lab/flow/fom/README.md) `sh packages/program/run --fom` runs a second Overnight file. The script combines the original comment ID with Repair's refusal reason. Stop before and after saving the flag request and check which fields reach Feedback.

[Can a wrapper leave out the listener?](lab/watch-request/README.md) Send one watch to a sandbox and leave another to the project. `sh packages/fabsh/run --watch-request` runs the two scripts with local callbacks and challenges the tests. This uses the packed reader, not an installed service.

[Run Overnight from a fabsh file](lab/flow/overnight.fab). The script imports local Programs, starts named instances and routes the replies. The [TypeScript test host](lab/flow/README.md) supplies the implementations, replays a real review comment, stops after the repair answer and verifies the recovered patch without asking for a second fix. The local recording needs `patch`, not a live agent or GitHub connection.

[Which `@today` did I ask about?](lab/deps/README.md) A separate Deps Program reads launch facts while the name moves. Compare a typed target argument with supplying a read for one instance.

[Can Brief switch notebooks without knowing Notes?](lab/brief/README.md) The same reader code worked with Notes and a map. The first test missed a shared cache even though it counted every visit. [Does Brief still see the next edit after Notes reopens?](lab/brief/replacement.md) [Can the caller tell whether Brief still needs a reader?](lab/brief/discovery.md) [Does an output called active fit Brief?](lab/brief/fit.md) [When should Brief refuse a notebook?](lab/brief/policy.md) [Can a stricter notebook supply Brief?](lab/brief/positive.md) [What can the script author do about an unknown match?](lab/brief/choice.md) [Can I run the same desk tomorrow with nobody there?](lab/brief/unattended.md) Run `sh packages/program/run` to try these with the packed Lab Program alone.

Historical product comparison: [Which notebook answered the script?](experiments/brief-script/README.md) uses the product's Program and a different Brief. It is not part of the Lab API check. Run `sh experiments/brief-script/run` separately with the GitHub CLI and network access.

## Program v1

[Run Program on the packed tea candidate](experiments/tea-candidate/program.md) with `sh experiments/tea-candidate/run --program`. This checks the existing package, two reads, [a fresh third read after an interruption](experiments/three-reads/README.md), [a retry that skips the preview](experiments/conditional-read/README.md) and [a saved preference with live permission](experiments/remember-preview/README.md). The [shared reader](experiments/checked-reader/README.md) tests saved successes and failures with two initializers. `sh check` stays on published npm dependencies.

Start with [the complete Notes author file](examples/notes/whole/Notes.ts) and [its typed caller](examples/notes/whole/caller.ts). Run `sh packages/program/run` to try [the standalone package](packages/program/README.md). [Retry an Undo](lab/whole/README.md) after another Archive. For just Save, see the [first author](examples/notes/Notes.ts) and [caller](examples/notes/caller.ts).

[Add Search and Archive](examples/notes/find/Notes.ts) and use `Schema.TaggedError` for domain failures without changing the runtime. Run `sh lab/run find` to try the two-reader case.

[Archive with Undo in Desk](examples/desk/Desk.ts). Two people archive different notes. Does each Undo restore the intended note? Run `sh lab/run desk` to [try the example](lab/desk/README.md).

### Earlier comparisons

[Replay both save orders on tea's proposed fix](experiments/tea-candidate/README.md). The candidate recovered both answers in all eight trials. Measure what the journal returns on longer histories with `sh experiments/tea-candidate/run`.

[Can tea recover both saved answers?](experiments/tea-parts/README.md) One unfinished command, two restarts. The original messages survive, but tea 0.44.0 can stop returning the first. Run `sh experiments/tea-parts/run --reproduce` to check that failure pattern.

[Recover a theme after deleting the file](lab/tool/README.md). The Lab host keeps one Tool result across an unfinished creation. `sh packages/program/run` exercises the packed package.

[What if the same Tool runs twice?](experiments/two-reads/README.md) A temporary build can publish a different result from its original saved answer after a checkpoint on tea 0.44.0. `sh experiments/two-reads/run --reproduce` checks that failure without changing the one-read host.

[Historical comparison: stop Notes after reading a file](experiments/first-read/README.md). Saving the read avoids a second read but records the text even when Policy refuses the import. Run `sh experiments/first-read/run` from a checkout with history through [PR 25](https://github.com/kamp-us/kalfa-lab/pull/25) to compare both temporary builds.

[Run Notes on a patched product build](experiments/notes-save/packed/README.md). The same two files fail on the original package and work on a private build. Six storage failures show when Save can safely answer.

[Can a caller tell which note its Save created?](experiments/notes-save/README.md) Compare the same Save handler in the TypeScript draft and a pinned Kalfa runtime. [Follow two callers](experiments/notes-save/ownership/README.md) through reversed delivery, an absent shared list and a failed journal write.
