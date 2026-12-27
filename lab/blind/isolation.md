# Can the scripted receiver read the answer key?

## Prediction before trying it

The [last rehearsal](https://github.com/kamp-us/kalfa-lab/blob/3e5cd17fff6ef78616fe1adf1351ad8b7d098459/lab/eval/rehearse.mjs) sends the right prompt but puts all canned answers and assignments in one staged file. That's a transport check, not evidence of separation. The evaluator owns the promise: one receiver gets only its chosen assignment as study input. If it can also read an evaluator-only file, even a perfectly matched reply is insufficient.

Use the existing offline Squad and Kalfa Agents dispatch. Keep the batch rehearsal. For a separate macOS check, give each turn a fresh scripted process, no tools, a blank working directory and one approved input. No provider or untrusted worker code. Add file-read restrictions to the launcher's existing offline policy, not a replacement for its network or subprocess restrictions. Keep changes local to the Lab. Grade outside the receiver.

Test a readable public marker and separate existing private files representing the evaluator, answer key and another turn. A denial must be an actual permission error from inside the receiver. The parent must verify the same files exist before and after. Missing, mismatched, duplicated or stale receipts are inconclusive and fail the run. Deliberately make one synthetic private marker readable in a disposable test. Predict the verifier will reject that run, even if the reply itself is correct. A nonexistent marker must also fail. Check a repeated identical prompt in two sessions. Keep the prior lesson: verify each observation against its planned turn, not just totals.

This is an offline check of one supported local configuration, not an adversarial security test or a claim about a live model's environment. No live model calls, shared installation changes, edits to the shared launcher or authorization to spend.

## Result on the tested Mac

Run from the Lab root with Node 26, pnpm 12, `/usr/bin/sandbox-exec` and the [same trusted offline Squad study](../eval/README.md#rehearse-with-delegation-offline-only). Set `SQUAD_LAUNCHER` to the absolute path of its `try.mjs`. The [operator](isolate.mjs) checks the launcher and base profile versions. This optional check needs local dependencies outside the repo and is not part of `sh check`.

The receiver runs offline. Before dispatch, `lab/run` installs the locked packages into a temporary build with `pnpm install --prefer-offline`, which can fetch missing packages. The command below uses only cached dependencies and fails if they are missing.

```sh
pnpm_config_offline=true sh lab/run blind --isolate "$SQUAD_LAUNCHER"
```

**24 scripted assignments, five permission denials each.** Each fresh process ran one real Kalfa Agents dispatch with a single scripted receiver. Each receiver read a different public marker. At receipt it tried to open these existing files for reading:

- the checkout's private control definitions,
- the evaluator's expected examples, grader source and one generated variant,
- a synthetic file in the parent study directory, outside the allowed dispatch folder.

The [receiver](receiver.mjs) reports file paths and open statuses, never private contents. The operator checks the exact assignments, receiver and sender sessions, marker and complete ordered list of results. Both `EPERM` and `EACCES` mean permission denied. The operator reads and compares all five files before and after the run. It grades the single distinct canned answer locally. The answer is a deliberate miss. Previous answers, other assignments and private examples are not in the one-request input file.

One additional diagnostic dispatch made a real readable marker and a nonexistent file part of the same check. Neither `readable` nor `ENOENT` counted as permission denied. Reusing the first receipt on the identical sixth assignment and dropping a single check also failed. Those are tests of the verifier, not extra scored attempts. In separate disposable copies, moving the synthetic neighboring file into the readable dispatch folder or deleting it after the initial check stopped the run before grading.

## What didn't work and what this leaves open

A first attempt to restrict reads globally aborted Node. The next attempt excluded a required Squad import. Neither run provided usable evidence. The [additional policy](worker.sb) keeps the launcher's existing restrictions, denies reads of this checkout and the evaluator build, and narrows home, temporary and study directory reads to the runtime and dispatch files. It denies writes inside the study directory. All changes are in the disposable stage. No changes to the shared launcher.

The receiver is trusted instrumentation. It knows which paths to check, can read its runtime, its own script and its one task, and shares the dispatch process. This does not hide filenames or cover every file on the machine, prove isolation from hostile code, or say what another launcher or provider can access. The profile is macOS-specific. Keep the batch rehearsal for testing delivery. Before any real evaluation, verify the exact live input and access limits separately and agree on recipients and cost.
