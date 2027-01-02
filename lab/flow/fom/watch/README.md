# Does Watch get the directory in the file?

```sh
./fabsh examples/remind/remind.fab
sh lab/flow/fom/composition/run --watch
```

The [Remind file](../../../../examples/remind/remind.fab) starts `watch --path "./exports" as files`. Before this change the demo read the flag and constructed two matching events. Watch never started. Editing the path seemed to work even if the Program received nothing.

Now the local launcher decodes literal flags together using the Program’s argument declaration. The native host opens [Watch](../composition/plan.mjs) with those values. Its [scan handler](../composition/programs.mjs) gets a candidate `{path, change}` and compares the path to its own startup directory. A direct child produces `scanned`. Watch records other attempts too, but emits nothing for them. The host reads the saved event rather than copying the candidate into a new event. A test that checks only the report could miss a bypass.

The file demo supplies `./exports/mix.wav` and `./renders/mix.wav` for changes A and B regardless of the script. For a concrete edit, [switch directories](../../../../examples/remind/README.md). In a [private prompt](../prompt/README.md), `--scan` supplies a candidate to every Watch. The runtime saves the configured path with each instance. Reopening the same job uses the saved source and the same Watch history. The one-shot file command still starts fresh.

The earlier [Watch example](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/replace/programs/Watch.ts#L9-L26) took a folder at startup, then asked a supplied worktree for changes. Here a simulated file change is the input. No real filesystem monitoring, background polling or Git access. The two allowed directories are still part of this Watch declaration. This does not add `args` headers to scripts or a general loader. The file checker handles synchronous literal decoders. The example host runs one request at a time, and the checks cover clean process restarts, not a crash between emission and delivery.

## Checks that could fail even with the right report

[Two independent checks](compare.mjs) each use two prompt jobs and 20 steps. They read the original stored arguments, applied Watch inputs, emitted events, Brief reviews and Listener receipts around a restart. Each rejected ten altered histories and accepted two alternatives: reordered fields and consistent changes of opaque IDs.

Both missed the same real bug when injected. They always used `files` for exports and `incoming` for renders, so choosing a directory from the alias could pass. [The extra check](check.mjs) reverses those pairings. It also opens two instances at once, swaps their paths without changing names, then gives both the same path. An invalid path on the second start must stop the first one from opening. In the prompt, a third Watch without a listener still records the change. This caught filtering by handler presence before delivery. Copying a change without changing either field is valid. Filtering in the prompt before Watch is not.

`sh packages/program/run --fom` checks the same optional and required fields in direct setup and a local file start, including a numeric flag decoded from text. It checks locations for missing, invalid and repeated flags before any connection opens. `sh check` is a separate regression run.
