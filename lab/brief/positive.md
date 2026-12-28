# Can a stricter notebook supply Brief?

```ts
// Independently authored notebook
const Id = Schema.Int.check(Schema.isGreaterThan(0))
// Brief's existing row declaration
const Rows = Schema.Array(Schema.Struct({ id: Schema.Int, text: Schema.String }))
```

A script author wants to choose this notebook without changing either Program. A positive integer fits an integer field. A positive number might not. Decide before setup or any reader call. No shared notebook import, extra declaration, conversion or trial read.

## Prediction before testing

[Chief 2's guard trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-contract/guard.test.ts#L12-L63) varied contracts and checked saved answers in both directions. Read, not rerun. [Our last launch check](policy.test.ts#L22-L29) compared the ID schema object with `Schema.Int`. It covered two different row declarations but neither changed how its integer field was built. Keep the question about direction. Remove migration, history matching and the choice of policy. Use the actual [Brief](Brief.ts) and new Lab Programs.

Predict the old test refuses the positive integer. Compare with asking whether the offered numeric field retains the actual integer check Brief requires. In these direct required fields, adding a check only removes possible values. Expect the stricter declaration to pass, the reverse direction not to pass, and a positive number allowing `8.5` not to pass. A separately constructed integer check might be unrecognized. Record that as unknown, not incompatible. No general schema comparer.

Test the decision independently of example values. For admitted cases, check setup, producer reads, delivered rows, replies and reports per request, including a repeat after a change. Contrast an invalid choice that superficially looks just as strict. Ask a reviewer for a mistake and a valid alternative. Keep checks on both sides of the reader from the last experiment. No policy or API adoption.
