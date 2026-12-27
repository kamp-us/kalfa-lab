# Two callers, one file, one saved import

**Sharing an Effect does not share a decision or a result.** A title library and the body importer each run the same file read. The example reader asks on each call. Program stages both jobs’ writes, and tea keeps the complete import. It does **not** save the individual file answers here.

[Reader and initializers](../../packages/program/test/Reader.ts) · [Process and real file adapter](../../packages/program/test/reader-child.ts) · [Checks](../../packages/program/test/reader.test.ts) · [Prediction](prediction.md)

```ts
const read = Effect.fn(function* (path: string) {
  const allows = yield* CanRead
  if (!allows(path)) return yield* new ReadDenied({ path })
  const load = yield* Load
  return load(path)
})
```

The reader owns this check. The two jobs don't have to remember to register a check first. This is a test-only Effect function, not `@kalfa/permissions`, a public Tool API or a rule for code that uses another reader.

## Seven processes, one Notes journal

Run `sh packages/program/run` (included in `sh check`). The parent checks every attempt before changing the next input. Each row starts a fresh Node process on the same fenced file journal. The test adapter supplies the decision, records attempts before the file call and records successful reads after it. The temporary observation trace is separate from the notebook journal.

| Attempt | Decisions | Reads | What survived in tea |
| --- | --- | ---: | --- |
| No file exists | deny | 0 | One pending creation |
| Stage Weekend, withdraw permission | allow, deny | 1 | Identical pending entry, `ReadDenied` to the caller |
| Stage Monday, exit 17 before the next read | allow | 1 | Identical pending entry |
| Delete the file, deny again | deny | 0 | Identical pending entry |
| Allow both, exit 18 after the answer append, before acknowledgement | allow, allow | 2 | One `init_ok`, not yet applied or confirmed |
| Delete the file, reopen with reads denied | none | 0 | Original command confirmed, answer applied before the client reads either output |
| Reopen again | none | 0 | Identical completed entries |

On the fifth attempt the file starts with `Tuesday` and `discard`. After the title job stages `Tuesday`, the test replaces the file with `Wednesday`, `rice`, `milk`. The second job skips its heading and takes `rice`, `milk`. The saved cells and both recovered outputs match the two respective calls. The markers make a swapped or reused result visible. **Committing together does not mean the two jobs read one snapshot.** This isn't a recommendation to mix versions of a real document.

The parent compares all serialized entries of the Notes log. The interrupted attempts keep the original notebook and outstanding command. After success, the parent also checks that the rejected, interrupted and discarded text did not appear in the tested entries. This says nothing about copies elsewhere. The reader uses real files but no external network, multiple writers or power-loss protocol.

## What the first checks missed

The first build caught a missing `ReadDenied` import. [The first runnable revision](https://github.com/kamp-us/kalfa-lab/commit/364361832dddf45c94459d9716c735404f56f5fe) passed 31/31. It inferred that the title had been staged from reaching the second permission check. Delaying the title write until after the second read still passed. That version could not prove rollback of a staged title. The second job now reads the actual pending title and reports it to the test before anything else. The callback also lets the test withdraw permission or stop there.

[The preceding review](https://github.com/kamp-us/kalfa-lab/pull/17) caught a missing journal observation. I checked the missing-file case from the start here, but my first checks stopped searching for rejected text after the answer append. Simulating `cart` in the later confirmation also passed. The parent now checks after recovery too.

Apply one patch in a disposable checkout, e.g. `git apply --unidiff-zero lab/reader/stale.patch`, then `sh packages/program/run`.

| Deliberate change | First runnable revision | Revised check |
| --- | --- | --- |
| [Reuse permission by path](grant.patch) | Rejected | Rejected on withdrawal |
| [Read twice but return the first lines twice](stale.patch) | Rejected | Wrong body: `discard` |
| [Delay the title write](delay-title.patch) | Passed | Missing staged title |
| [Insert `cart` in the observed confirmation](late-log.patch) | Passed | Rejected after recovery |
| [Return a copy](copy.patch) | Passed | Passed |

I also forced the test host to rerun this import after its answer survived. Both revisions rejected the extra check on recovery. The unmodified packed suite passed 31/31. These are deliberate controls, not discovery scores or failures observed in the shipping host.

## Where durability stops

Before a complete answer, one read may happen again on another attempt. After that answer, recovery needs neither the files nor fresh permission to import them. Creation is not access control on later opens. [Saving raw source text early](https://github.com/kamp-us/kalfa-lab/pull/16) is still rejected. This case doesn't decide what intermediate results a Tool may keep.

## What changes after this review?

The last reviewer caught the missed check when the file was absent. I covered it here, but nearly missed the delayed title and the extra text in the confirmation. I caught both by changing what happened **between** two successful observations. Next time I’ll check what the recovering process sees before it can redo any work.

Use two results the example explicitly allows us to save for one unfinished command. Stop twice, with and without a checkpoint (a shorter starting point for recovery). Compare each result in the original log with what the next process gets back from tea. Count repeated work separately, even if it produces identical results.
