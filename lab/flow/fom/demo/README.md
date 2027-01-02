# Run a fabsh file

From the repository root with Node 26, pnpm 12 and `patch`:

```sh
./fabsh examples/overnight/overnight.fab
./fabsh lab/flow/fom/two-routes/remind.fab 'remind with { book: @can } as today'
```

The first file has no notebook. Comment 41 goes to Repair and then Checks. Repair declines 42. Only Feedback receives the flag for 42. Change `$comment.id` to `$comment.revision` in the file: `@pr:flag` should now receive `rev-42`. Both fields are strings. Checking the type alone would miss a runner ignoring your edit.

The second file requires an existing notebook. Change `@can` to `@mine` in the command. Brief now sees two rows instead of one. Audit still receives just path and change. Omit the binding and the file cannot start. To try a smaller file, save this as `exports.fab` and run `./fabsh exports.fab`:

```fab
from . use watch, audit
watch --path "./renders" as drops
audit as history
on @drops#scanned ( -> @history:record )
```

Expect two calls to `@history:record` under `./renders`. Replace `record` with `missing`. No Program should open. An explicit caller names the file it starts. Without one, the runner does not parse the filename as a command.

To try [all six Programs together](mixed.fab), run:

```sh
./fabsh lab/flow/fom/demo/mixed.fab 'mixed with { book: @can } as today'
```

The [room check](check.mjs) makes Audit listen to Brief instead of Watch. Removing `events reported @digest#reported` then removes the outside reports, not the two internal Audit calls. The demo follows committed events until it runs out of work. It stops with an error after 100 events to bound loops. It doesn't specify ordering between independent handlers.

## Where `from . use` looks

[The three examples](../../../../examples/README.md) use the same file command. The Lab supplies a fixed set of Programs per example folder. `checks` in CI runs tests on a local commit. `checks` in Overnight verifies a sample proposal. Run either script from the other folder and its imports stay put. Renaming a script in place keeps its room. Moving it can change which Programs it can import.

The Remind room supplies a sample start with `book: @mine` when no caller is given. An explicit start must provide the binding itself. Other loose scripts retain the previous sample room, with no implicit notebook. This is not automatic discovery of new Programs or parent directories.

`sh lab/flow/fom/composition/run --examples` tries renamed and edited scripts from different working directories. The old Lab file paths link to the editable examples. The first comparison treated an unchanged recording as a separate control and stopped on a wrapped assertion. It now replays the original once and distinguishes a failed assertion from a crashed test.

## What's real

[One reader](../script.ts), [one launcher](../engine.ts), [one evaluator](../fom.ts). The launcher resolves imports, arguments and bindings from declarations. It checks all handlers, opens each local alias, selects handlers by event source and name, and resumes earlier requests through the evaluator. A supplied read connection is not a local start. [Tests with an unrelated price feed](../engine.test.mjs) switch two instances of the same Program, change a read while a receipt is missing, then reopen twice.

[The demo room](room.mjs) supplies local Programs, two sample comments per Feedback and four file changes per [Watch](../watch/README.md). Each Watch checks its own directory and emits two matching scans. It supplies the proposal, verification answer and synthetic notes. No GitHub writes, real patch application, file watching or installed shell. The printed calls include private inputs. This is a trusted local trace, not the public event stream. Each invocation gets new temporary storage and in-memory progress. The packed consumer uses tea 0.45.0 and the temporary Program recovery patch.

## Check recovery separately

`sh packages/program/run --fom` includes [real process exits](../restart.test.mjs) and two independently written [checks](../engine-tests/compare.mjs). Each check runs four jobs, 24 steps with actual Programs. One test interruption throws after Feedback answers. The next opening checks the journal and looks up that request. Ten altered recordings and two harmless variations run on detached copies, not ten edited workers. `sh lab/flow/fom/composition/run`, `sh lab/flow/fom/remind/run` and `sh lab/flow/fom/two-routes/run` use the same launcher with Remind's disk fixtures. `sh check` runs the broad baseline separately.
