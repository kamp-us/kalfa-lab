# Overnight: which comment needs a decision?

Run [overnight.fab](overnight.fab) from the repository root:

```sh
./fabsh examples/overnight/overnight.fab
```

The Lab simulates two review comments and the replies. Comment `41` reaches `@verifier:verify`. Repair declines `42`, so `@pr:flag` gets `commentId: "42"` and the reason `Missing context`.

[repair.fab](programs/repair.fab) now defines `@repair:propose`. It passes the comment to the sample patch maker. If the patch maker needs a decision, Repair passes `NeedsDecision` back to Overnight. Overnight knows which comment to flag and still has its ID. The patch maker supplies just the reason.

```fab
from . use patcher

patcher as tool

operations propose --id --url --revision --body (
  -> @tool:propose
)
```

**Try it:** copy `overnight.fab` to `examples/overnight/trial.fab` beside the original. Replace `$comment.id` with `$comment.revision` in the copy and run `./fabsh examples/overnight/trial.fab`. The flag now names `rev-42` instead of `42`; the reason stays the same.

Run `sh lab/flow/fom/composition/run --repair` to compare the native and scripted versions. The [crash check](../../lab/flow/fom/repair/subject.mjs) stops the worker after the patch maker has saved both answers. It recovers them in reverse order, then restarts once more. This check stores the caller’s progress. The ordinary demo starts fresh.
