# CI: which push passed?

Run [ci.fab](ci.fab) from the repository root:

```sh
./fabsh examples/ci/ci.fab
```

The Lab runs `node --test` on two local Git commits and simulates the GitHub PR. Compare `report` with `current`: A passes after B is pushed, so B stays pending. B then fails (expected 375 cents, got 128). Reopening the PR from disk shows the same failure.

**Try it:** copy `ci.fab` to `examples/ci/trial.fab` beside the original. Delete `-> @repo:report` from the copy and run `./fabsh examples/ci/trial.fab`. Both tests still run, but both finish lines show `report: none` and B stays pending even after reopening.
