# CI: which push passed?

Run the same [ci.fab](ci.fab) twice from the repository root. The first command uses [programs/checks.fab](programs/checks.fab). The separate folder keeps a caller named `checks.fab` from overwriting its own dependency. The second uses the original native Checks for comparison:

```sh
./fabsh examples/ci/ci.fab
./fabsh --ci examples/ci/ci.fab
```

Look for `@git:checkout` and `@node:test` in the first run. Git returns a checkout of the requested commit. Node tests that checkout and returns the commit, verdict and evidence. `@ci:run` gives that last reply to its caller. The second run skips the inner calls. Each run creates new local commits, so compare A and B rather than literal hashes.

The Lab runs `node --test` on two local Git commits and simulates the GitHub PR. Compare `report` with `current`: A passes after B is pushed, so B stays pending. B then fails (expected 375 cents, got 128). Reopening the PR from disk shows the same failure.

**Read the original argument:** `operations run --commit (` declares the `commit` field. Its type comes from `@git:checkout`. To try an explicit mapping, insert this line between checkout and test in `programs/checks.fab`:

```fab
  -> { commit: $commit, directory: .directory }
```

`$commit` is what the caller sent. `.directory` is what Git just returned. This checkout returns the same commit it received, so the shorter example works without the mapping. Try `$typo` instead of `$commit`: the error points to the read before any checkout starts.

**Change the implementation:** in `programs/checks.fab`, change `node as node` to `node as runner` and `@node:test` to `@runner:test`. Run the first command again. The receiver changes but `ci.fab` does not. Remove the test call instead and the caller can no longer report the reply: a checkout has no verdict. The job stops before either Program runs. Restore the call before continuing.

**Change the caller:** copy `ci.fab` to `examples/ci/trial.fab` beside the original. Delete `-> @repo:report` from the copy and run `./fabsh examples/ci/trial.fab`. Both tests still run, but both finish lines show `report: none` and B stays pending even after reopening.
