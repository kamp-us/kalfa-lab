# Add Audit without changing the notebook

Run either file with the same start command from the checkout root:

```sh
fom=lab/flow/fom
start='remind with { book: @can } as today'
sh "$fom/composition/run" play "$fom/remind/remind.fab" "$start"
sh "$fom/composition/run" play "$fom/two-routes/remind.fab" "$start"
```

Both notebooks start with matching notes 7 and 9. Notes is offline during two simulated exports. Only the [second file](../two-routes/remind.fab) asks Audit to record them. Both jobs restart twice. Another client archives 7 in Can’s notebook. On reconnect both reviews should report `[9]`. Change `@can` to `@mine` and both report `[7,9]`. Try removing `events reported @report#reported` from a copy. Brief still sees the notes but the outside listener receives nothing.

The console shows synthetic private data alongside public reports. `RAW=1` also prints the journals. No real account, file watcher or installed shell is involved.

## Where the behavior lives

- [The script reader](../script.ts) uses `@kalfa/fabsh` for tokens and starts, then the [handler grammar](../parse.ts) for complete handlers, including nested refusals. [The checker](../compile.ts) checks each handler against the same declarations and keeps offsets in the original file.
- [The local host](plan.mjs) supplies Watch, Brief, Audit and the notebook choices. It checks every handler and the caller’s `with` before preparing the notebooks. [One worker](runtime.mjs) runs the same [evaluator](../fom.ts) for each handler. It saves progress separately for each change and destination. The old suite entry points only translate test inputs and observations.
- The host supplies simulated file changes and runs ready work sequentially. [Watch](../watch/README.md) receives all candidates, checks the configured path, and emits the matching scans. One writer, fixed source and aliases, distinct change IDs, one handler per destination. Brief sees **all** active text before filtering. This is not a permission or privacy guarantee. No migration of saved jobs between versions, shared destinations, arbitrary crash safety or general scheduling claim.

## Replay

```sh
sh lab/flow/fom/composition/run
sh lab/flow/fom/remind/run
sh lab/flow/fom/two-routes/run
sh lab/flow/fom/selectors/run
sh check
```

The first command uses the two actual files. It compares notebook identities and every row received by Brief, not just the final IDs. It also runs two independently written suites (six histories and 48 steps each). Each suite runs on disk. Fourteen deliberately changed recordings and a harmless key reorder run on detached copies. The next two commands keep the earlier checks, including real worker changes and process exits. The selector now uses the same reader and map evaluator without patching them. The focused scripts use a disposable packed tea 0.45.0 build with a Program recovery patch. `sh check` runs separately on the repository baseline.
