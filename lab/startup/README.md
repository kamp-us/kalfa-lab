# One repository per instance

The original Lab host refused every Program with startup arguments. A test could give an argument to setup itself, but the runtime never saw it. Now a Program can use its declared arguments directly. The client still supplies each operation's input separately.

```ts
const host = yield* open(review, live, disk, {repository: 'studio/ink', revision: 7})
yield* host.client('one').operations.check('A')
yield* host.client('two').operations.check('B')
```

[The complete example](restart.mjs) has a real Program, an on-disk journal and a sample `check` handler, not a Git checkout. Run it with `sh packages/program/run --startup`. The [Deps study](../deps/instance.test.ts) now uses the same host to pass a selected instance to `DepsAt`.

## What happens on reopen?

The host encodes and validates the arguments, saves them at notebook creation and decodes a fresh copy for setup. The author gets the number `7`, even though the stored value is the string `"7"`. A different property order is fine. A different repository is not. The caller must supply the arguments again to reopen. Old argument-free notebooks have no recorded arguments and count as `{}`. One writer only, trusted JSON and declared codecs. This adds a read before boot. Don't put secrets in these journals.

The disk test launches four processes: check A; try another repository and observe zero setup or work; reopen with the original values and check A then B; reopen again. The notebook ID stays the same. The handler ran once for A and once for B. This is a clean restart, not a test of arbitrary process interruption. Configured launches compare the stored arguments before setup. With an empty declaration, we keep the earlier check for missing handlers before any storage access, then check for an incompatible old configuration before boot.

## What could fool the checks?

Two independently written tests exercise the real `open`, including wrong input, mutation, reopening and another notebook. [The variants](variants.mjs) wrap `open`, not a table of expected answers. Both tests reject a changed branch on reopen, silently discarding a replacement repository or changed options, and stripping extra fields. Both accept different key order and a delayed copy. Only the blind test caught rounding a fractional depth. [The added check](compare.mjs) also rejects a number outside the safe integer range. It checks setup and journal birth separately.

Early versions admitted undeclared options on Programs with no arguments and touched storage before validating argument-free handlers. [Empty declarations](../../packages/program/test/startup.test.ts) and [initializer checks](../../packages/program/test/initializers.test.ts) cover these separately.

The earlier [construction study](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/construction/kalfa/Store.ts#L158-L169) compared opening arguments to the saved ones. This check uses the Lab's own Program package and journal, not that implementation. It doesn't add script `args` declarations, a file watcher, permissions or a general loader.
