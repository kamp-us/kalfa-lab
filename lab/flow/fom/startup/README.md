# One set of arguments per script instance

Run the [configured Overnight file](../../../../examples/overnight/configured/overnight.fab) from the repository root:

```sh
./fabsh examples/overnight/configured/overnight.fab \
  'overnight --repository kalfa-lab --intent "Fix startup bugs" --scope lab/flow as night'
```

The file declares `args --repository --intent --scope`. The repository goes to Feedback, Checks and [a second script](../../../../examples/overnight/configured/programs/repair.fab) that starts Patcher. Each comment supplies a new revision and problem. The handler reads the original intent and scope every time. Inspect the actual `@verifier:verify` input: its repository came from Patcher’s startup, not the comment. The Lab supplies sample comments, patch text and check results. It neither opens a real repository nor enforces a permission boundary.

Try removing `--scope lab/flow`. The diagnostic points at the alias in `<start>` and names the missing flag. Try changing `$scope` to `$scop` in the handler. That points into the script instead. Neither run should start a child.

## What to check

`sh lab/flow/fom/composition/run --startup` uses the same file launcher with private, persistent job directories. The ordinary command above always creates a fresh job.

- `check.mjs` starts the same file twice, with the same alias. Only scope differs. Both jobs handle the same comments in opposite scheduling order. Inspect the requests recorded by both patchers and both verifiers. A malformed start in a scripted child must also fail before the parent opens its first Program.
- `crash.mjs` kills a worker after 41 finishes. Changing only scope on reopen must leave all files unchanged and make zero native opens. Reopening with the original arguments must deliver 42 without repeating 41. A separate live job processes 41, 42 and a new 41. Reading the same events again adds nothing. This is not an interruption in the middle of a call.
- `compare.mjs` runs two independently written histories. It compares notebook identities, saved startup values and committed Patcher operations. The variations change recordings, not live code. These histories alone cannot tell whether an earlier child opened before a refusal or whether an extra send hit a cached reply.
- `sh packages/program/run --fom` includes [unrelated Programs](../startup.test.mjs), numeric conversion, dates, optional fields, named operation inputs, conflicts and moved diagnostics.

## Limits

Bare flags are required. Types come from the receiving fields, including fields reached through maps. As with ordinary mapped calls, the Lab checks the same declared schema, not arbitrary type equivalence. It accepts synchronous literal codecs suitable for JSON storage. The packed reader knows more syntax than this launcher: explicit argument types, defaults and arbitrary script discovery are out of scope. The examples use fixed rooms, one writer and trusted local storage. Script arguments are stored, not secret. Existing call recovery still has its own limits.

Earlier work: the [product test](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/os/src/Defaults.test-support.ts#L207-L214) checks the actual child's start. [Watch request](../../../watch-request/watch_request.fab) expands references but observes listener calls. [Watch](../watch/README.md) receives a literal directory. Here both the initial value and later requests must reach the actual children.
