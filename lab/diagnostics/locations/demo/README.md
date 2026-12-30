# Why does `$proposal` fail here?

Two scripts say `Unknown name $proposal` at the same line. In one, the author never named it. In the other, Repair refused before it could supply a value. Can you tell which happened without reading the English message?

From the Lab root, with Node 26 and pnpm 12:

```sh
sh packages/diagnostics/run --demo
```

Open `lab/diagnostics/locations/demo/index.html` in a browser. No server or network is needed after the build. Run the command again after changing the code. The repository keeps the source, not a second copy of the compiled dependencies.

1. Compare **Repair refused** and **Never declared**. Click a location to find the corresponding line. Switch to **Raw JSON** to compare the codes and named relationships.
2. Under **Repair refused**, omit `errorHandler`. Only the submitted report changes. The collector should receive nothing. Restore the field and check the next report.
3. Under **Missing handler**, change two sources to one. The display loses a row. In the raw report `sources` must still be an array.

The page runs the packed `@kalfa/diagnostics` package, the [test caller](../../../../packages/diagnostics/test/overnight.mjs) and the [generic command](../../../../packages/diagnostics/test/command.ts) locally. The script text illustrates caller-supplied errors. No compiler, editor integration or running Repair service supplies these reports.

The normal package run checks [the examples](examples.test.mjs) with the other packed tests. Only `--demo` installs the pinned esbuild tool in a disposable directory and builds the browser page. The first build may need a network connection to fill pnpm's cache.

## Check the page

With `agent-browser` and its browser installed, run these commands from the Lab root after building:

```sh
demo=lab/diagnostics/locations/demo
agent-browser --session kalfa-locations --allow-file-access open "file://$PWD/$demo/index.html"
agent-browser --session kalfa-locations eval --stdin < "$demo/check.js"
agent-browser --session kalfa-locations close
```

The [browser check](check.js) prints the assertion count and highlighted lines or throws at the first mismatch. It checks both views after omitting and restoring `errorHandler`, then switches cases twice and checks `sources` with two items and one. Each submission uses a fresh collector. Switching views reads the same result.
