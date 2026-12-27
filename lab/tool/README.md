# Recover the theme without keeping the file

[Program author and process cuts](../../packages/program/test/theme-child.ts) · [Parent checks](../../packages/program/test/theme.test.ts) · [Changed or missing call](../../packages/program/test/tool.test.ts) · [Implementation](../../packages/program/src/internal/tool.ts) · [Prediction](prediction.md)

The Settings author wants `dark` or `light` from a settings file. It is OK to keep the public path and the answer, including a missing theme. It is not OK to keep the other lines. The [earlier Notes experiment](../../experiments/first-read/README.md) kept raw text even when a later check rejected the import.

```ts
const ReadTheme = Tool.make("ReadTheme", {
  parameters: Schema.Struct({ path: Schema.String }), success: Theme, error: NoTheme,
  execute: Effect.fn(function* ({ path }: { readonly path: string }) {
    const load = yield* Load
    const theme = load(path).find(Schema.is(Theme))
    if (!theme) return yield* new NoTheme({ path })
    return theme
  }),
})
```

`Tool` is an experiment in `@kalfa/program/lab`, not in the main export. The initializer checks permission before `yield* ReadTheme({ path })`. It then stages the theme. Both the permission check and staged write run again while creation is unfinished. The Tool's `execute` does not run again if tea has its saved answer. Reopening a completed notebook runs none of those steps.

## Where we stopped

Run `sh packages/program/run` or `sh check` with Node 26 and pnpm 12. Tests use a packed Program on published tea 0.44.0. The parent checks the reader trace, the full serialized log for excluded markers and the stored fields. The child checks applications and confirmation before asking for the first output.

| Stop or refusal | What the next process saw |
| --- | --- |
| Permission denied with no file | No reader attempt. Only creation was pending. |
| Exit before the first answer append | After `light` changed to `dark`, a new read returned `dark`. |
| Exit after the answer append, before acknowledgement | Denial blocked use, but did not erase `dark`. An allowed retry restored it even with the file deleted. |
| Storage rejected the append | The host reported `StoreFailed`. A new read saw the change. |
| Storage wrote the answer but reported failure | The host reported `StoreFailed`. The next process got the old theme without a read. |
| No theme, exit after staging the fallback | The author received a `NoTheme` instance both times, not plain JSON. Adding `dark` did not change the saved failure. The author chose `light`. |
| Second execution of the same Effect | Rejected, both on the first attempt and on replay. A retry with one call still works. |

Only `init_ok` publishes cells. One numbered `tool_answer` belongs to the unfinished creation, not to every call with that input. A later refusal does not remove it. `sh lab/tool/upgrade` packs [the last Program without Tools](https://github.com/kamp-us/kalfa-lab/commit/c6088ab631834c9dcc853c975c0434c3f9f959d8) and the current one. The old process saved a complete ordinary import and exited before acknowledgement. The new process reopened twice with the file deleted and no reads. This checks one upgrade path, not downgrade or arbitrary migrations.

The upgrade and historical import comparisons need that commit in local Git history. Applying the historical patches to the new runtime failed, so their runners now extract the old source rather than silently changing the experiments. The original blind grading source digest stays frozen.

## Limits

One writer, one awaited, repeatable Tool during creation. This does not cover concurrent or detached calls, arbitrary outside writes, power loss, recovery after many checkpoints, or exactly-once execution. [Tea's two-part checkpoint bug](https://github.com/kamp-us/kalfa-lab/pull/19) is still a reason not to generalize. There's no automatic check of changed meaning behind an unchanged name and input. There's no expiry, erasure or general protection against an author returning sensitive data. The permission service and the missing-theme fallback belong to the example.

## What changes after this review?

The previous Watch check taught us to observe the point where a reply becomes usable. Here the test observes the staged theme before the final answer. In separate disposable copies apply `git apply --unidiff-zero lab/tool/reread.patch` or another patch below and rerun `sh packages/program/run`.

- [Reread and still return the original](reread.patch), [ignore changed input](mismatch.patch), [skip restaging](skipped.patch) and [return a plain error](plain.patch) all fail. [Copying the saved answer](copy.patch) passes.
- The first type check allowed a Tool to stage writes that replay would skip. The builder restricted execution services. Independent review found the executor could also widen a declaration. The compiler had accepted `error: Schema.Never` with a failing executor. The packed tests now require rejection of an undeclared success and error. Review also prompted the uninterrupted run and both storage errors.
- [Can spotted a different miss](https://github.com/kamp-us/kalfa-lab/pull/26#issuecomment-8132410383). A mismatched call threw, but catching it let creation finish as if the answer had been used. The new regression failed before the fix. Only a match consumes the saved result now. The original call can still recover it.

Next, challenge the assumption that an answer belongs to the right execution when an author deliberately repeats the same call. Verify the published tea update independently before relying on its multi-answer behavior.
