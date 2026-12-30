# Can an editor use the existing reader without the product?

Yes, for [reading and cursor hints](../../packages/fabsh/README.md). There is one catch: if the editor mutates a file handle, an old hint can point at the new revision. The same thing happens in the product. This comparison keeps that behavior visible, not required of future readers.

```sh
sh packages/fabsh/run              # clean install, strict types, reader and route tests
sh packages/fabsh/run --challenge  # also challenge the types and each test suite
```

Run these from the Lab root with Node 26 and pnpm 12. `sh check` includes the first command. The challenge runs each suite in a fresh process for each version. Set `VERBOSE=1` to see the diagnostics, failed assertions and call counts. No network needed once the build dependencies are cached.

## What we compared

The [earlier experiment](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-replace/fabsh.test.ts) classified lines by node kind or fault, then called Notes by hand. We read that test but didn't rerun it. Checking just the node kind would miss the reader assigning both routes to the same listener:

```fab
@mine: saved -> @today.heard { id: id }
@mine: saved -> @later.heard { id: id }
```

Check both addresses in one reading. In a second test, leave path, text and cursor alone and request revisions `007`, `7`, `007` without any intervening drafts. Check the revision immediately. See [three small regression tests](../../packages/fabsh/test/guard.test.mjs).

For each round, the builder and a separate verifier received the same caller promise, example and syntax types. Only the builder saw the implementation. We froze their submissions before comparing them. A third contributor supplied changed readers without seeing either suite. They change public results, not parser internals. `copy` clones the result and `consumer-copy` delegates unchanged. Both passed every suite, as did the installed package. Each bad version needs at least one suite that fails by assertion without other errors. `pass` on a bad version is a miss. `error` means a test broke, not a detection.

### First round: extraction

The [builder](../../packages/fabsh/test/builder.test.mjs) used 830 calls and the [blind verifier](../../packages/fabsh/test/verifier.test.mjs) 281, each within 12 tests and 1,000 calls. Both caught 7 of [8 faults](controls.mjs). Removing the explicit `id: id` mapping made both crash on `.length`. The coordinator's presence assertion catches that removal.

The coordinator then changed four more results. Both suites caught a mapping with shared locations and a hint for the wrong occurrence. Neither caught a stale revision or a second listener redirected to the first. The [follow-up](../../packages/fabsh/test/follow.test.mjs) used 112 more calls and still missed both. Changing the draft between revisions hid the immediate repeat. The short regression tests closed both gaps. These are known cases now, not new discoveries.

### Second round: installed package

The first scratch tarball exposed TypeScript source. Node 26 refused to strip types under `node_modules`. Compiling JavaScript and declarations fixed the import. The scratch test unpacked the tarball by hand. [The runner here](../../packages/fabsh/run) does a fresh pnpm install from the packed file after removing the build directory.

Before the new tests ran, we predicted at least one side would miss a change to just the file path or the second mapping's source. Both caught the path change. With two routes to the same input, the [builder](../../packages/fabsh/test/builder-consumer.test.mjs) caught `id: pk` being silently replaced by `id: id`. The [blind verifier](../../packages/fabsh/test/blind-consumer.test.mjs) missed it, then [caught it](../../packages/fabsh/test/blind-follow.test.mjs) by editing the left route while observing the right one. Each initial suite had six tests and 150 calls available; they used 75 and 94 calls. The follow-up used 33 of 60 calls. Both initial suites caught all [four independently supplied integration faults](integration.mjs), including dropping a route after a bad line. Both still crashed on the absent mapping. Across the two rounds, all 18 bad result variants have an assertion witness. Several probe the same behavior.

We also removed the installed declarations and JavaScript entry separately in disposable copies. Both type checks rejected missing declarations while Node still passed. Both Node imports failed without JavaScript while the type checks still passed. A valid JavaScript re-export passed both. Neither initial consumer noticed when both function signatures became `any`. The [blind type follow-up](../../packages/fabsh/test/blind-follow.ts) caught it by checking inferred return types and calls that must be rejected. [Replay that comparison](types.mjs) with `--challenge`.

## What the reviewer caught

The follow-up reused a mutable handle but checked only the latest result. A reviewer asked about the previous result. In [this probe](retained.mjs), changing `revision` from `007` to `7` relabels the old event hint before the next call. Changing only `path` also relabels the old refusal. A token from `read` and a hint given its own handle stay unchanged. The challenge prints the observations; it doesn't count this limitation as a successful fix.

For a separate comparison, use a trusted checkout of [the pinned product](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9) with its dependencies installed:

```sh
sh packages/fabsh/run --compare /path/to/tea-fabrika
```

[The comparison](compare.mjs) loads the product reader directly. It checks retained handles and compares whole returned values at file boundaries and the start, middle and end of each non-space run. Across 12 scripts, 2,809 prefix reads and 2,809 full-text hints matched. Agreement can't tell us if both are wrong. No claim about new syntax, checking declarations, full completion, execution or learnability.

## What changes after this review?

Keep the clean install and the negative type cases. Drop the hand-unpacked tarball as proof of installation. Before the next editor change, retain the old hint across the edit and check it **before** asking again. Next try the same spelling twice in one unfinished line. Observe the actual replacement and the untouched suffix, not just the suggested name. That needs the completion engine, not this reader alone.
