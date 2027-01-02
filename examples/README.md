# Try a fabsh script

Run any of these from the repository root with Node 26, pnpm 12, Git and `patch`:

```sh
./fabsh examples/ci/ci.fab
./fabsh examples/overnight/overnight.fab
./fabsh examples/remind/remind.fab
```

- [CI](ci/README.md): see why a passing test leaves the latest push pending.
- [Overnight](overnight/README.md): follow one comment to verification and another to a decision.
- [Remind](remind/README.md): switch notebooks and compare the notes for two scans.
- [Questions](questions/README.md): start a persistent room and answer two questions about the same file in reverse order.

CI runs real tests on local Git commits. The Lab simulates GitHub, review and repair inputs, file scans and notebook data. Each example folder supplies a fixed set of Programs for `from . use`. Keep edits in a copy beside the original, such as `trial.fab`: the script’s folder selects the room, not its filename or your working directory.
