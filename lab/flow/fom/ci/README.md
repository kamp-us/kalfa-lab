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

Run the checks and comparisons in the same packed environment:

```sh
sh lab/flow/fom/composition/run --ci
```
