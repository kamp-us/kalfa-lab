# Which push owns the PR result?

From the repository root, with Git, Node and pnpm installed:

```sh
./fabsh examples/ci/ci.fab
```

The packed Lab runner reads [ci.fab](../../../../examples/ci/ci.fab) as written.
Keep edited copies in the same folder. The older `--ci FILE` form still works
for loose copies outside the example rooms. The script sends the pushed commit ID
to Checks and forwards the answer to the repository. It cannot supply a command
to run. Try a copy with `-> @repo:report` removed. Both tests still run, but
no report arrives and the PR stays pending.

Read the five rows in order. The short hashes identify real local Git commits.
Each push starts `node --test` in an isolated checkout of that commit. The host
holds A's answer until after B is pushed; the test processes **do not** run
simultaneously. `finish` releases an answer. Compare the incoming `report`
with `current` on the same row:

- A passes, but its late report leaves B pending.
- B fails: three items at 125 cents should cost 375 cents, not 128.
- A clean reopen reads B's failure and evidence back from disk without retesting.

The GitHub repository, push notifications and single PR are simulated locally.
There are no GitHub writes. The host supplies the two changes and the test;
the test exit and assertion details come from Node. The reopen starts a fresh
handler after all calls have finished, not full crash recovery. The temporary
repository and PR data are removed after the run.

Each push uses a different commit. The example does not decide which result
wins if someone asks to recheck the very same commit. The first two test
suites also missed an old green result overwriting a newer failure when B
reported first. A separate check now reverses delivery and repeats it with
two passing commits, checking the exact message as well as the verdict.

## Keep the caller, change Checks

The [example](../../../../examples/ci/README.md) uses a fixed room. The host mounts [programs/checks.fab](../../../../examples/ci/programs/checks.fab) under `checks` and supplies two native Programs inside it. `--ci` selects the old native implementation for comparison. Neither the language nor the loader scans a directory for arbitrary commands. The Git and Node Programs use the same isolated repository helper as the native version. They execute only the generated example, not a supplied path or command.

The [operation linker](../operation.ts) checks one grouped operation. Its first call is direct. The author names every input once with `--field` flags, in any order. The first call supplies their types. Later calls can use mappings: `$commit` reads this invocation’s original input, `.commit` reads the current value. Mapping the header to resolve a name collision is not supported. The last call supplies the reply schema. Direct calls require the same schema object. The caller checks that inferred declaration before opening any Programs. No nested script loading, declared errors, public events or outputs on this operation. The ordinary demo starts fresh. The crash test below keeps the caller’s progress and the identity of the final call. Usable checkouts still live in memory.

The [argument check](../arguments/subject.mjs) deliberately returns different values from a test connector. Two invocations reach checkout before either answer arrives. The second finishes first. Both the receiver and the final replies must distinguish the original inputs from the resolved commits, including when the script swaps the reads. A real Git checkout would hide the mistake because the commits match. `--swap` runs these checks too.

The [swap checks](swap/check.mjs) switch between two Node instances, check replies before the PR can strip fields, and submit another push after a clean reopen. The [tool checks](tools.test.mjs) test a checkout after HEAD moves and combine two independent promises: right commit and truthful verdict. The two separate suites each observe eight jobs. The comparison edits recordings, not live implementations. Child process exits are observed independently of reported verdicts.

Run the checks and comparisons in the same packed environment:

```sh
sh lab/flow/fom/composition/run --ci
sh lab/flow/fom/composition/run --swap
sh packages/program/run --fom
```

## What if Node saved the verdict but the script never heard it?

```sh
sh lab/flow/fom/composition/run --lost-verdict
```

The [worker](recovery/worker.mjs) runs the same two scripts with a caller that saves its progress on disk. Before sending the last call, the script runtime records which request belongs to this invocation, including the original recipient and input. The last call supplies the whole reply. That lets the script ask Node for that answer without running Git or Node again.

The [test](recovery/subject.mjs) stops the worker with SIGKILL after Node saved its answer, before the script received it. It checks Node’s journal and restarts the worker. It also interrupts a lookup, substitutes a different Node instance and restores the original, and restarts after reporting. Count sends and lookups as well as test processes. A repeated send could return the same answer without launching another test. The test also writes a line each time its file runs. This catches a second run via `execFileSync` that the child process listener missed.

If Node never received the call, the PR stays pending. This does not recover an interrupted checkout, an unsaved test result, or a report interrupted during delivery. The experiment uses one writer, fixed scripts and a temporary directory. It does not simulate power loss or provide a command to resume a previous demo.
