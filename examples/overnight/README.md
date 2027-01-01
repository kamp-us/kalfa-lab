# Overnight: which comment needs a decision?

Run [overnight.fab](overnight.fab) from the repository root:

```sh
./fabsh examples/overnight/overnight.fab
```

The Lab simulates two review comments and the replies. Comment `41` reaches `@verifier:verify`. Repair declines `42`, so `@pr:flag` gets `commentId: "42"` and the reason `Missing context`.

**Try it:** copy `overnight.fab` to `examples/overnight/trial.fab` beside the original. Replace `$comment.id` with `$comment.revision` in the copy and run `./fabsh examples/overnight/trial.fab`. The flag now names `rev-42` instead of `42`; the reason stays the same.
