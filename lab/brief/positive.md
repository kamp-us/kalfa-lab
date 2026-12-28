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

## What survived?

The [previous test](policy.test.ts#L22-L29) asks whether the ID schema is literally `Schema.Int`. Adding a positive check creates a different object. In the [new test](positive.test.ts), the caller instead asks whether all the checks on Brief's ID are still present on the offered ID. It compares the actual checks in Effect's description of the schema (`ast.checks`), not their names or how many there are.

| How the author declares the ID | Same ID schema object? | Retains Brief's check? | With the new test |
| --- | --- | --- | --- |
| `Schema.Int` | yes | yes | starts |
| `Schema.Int.check(Schema.isGreaterThan(0))` | no | yes | starts |
| `Schema.Int.check(range)` | no | yes | starts |
| `Schema.Number.check(Schema.isGreaterThan(0), range)` | no | no | unknown, no start |
| `Schema.Number.check(Schema.isGreaterThan(0), Schema.isInt())` | no | no | unknown, no start |

An independent reviewer suggested the [existing 1–99 range](../blind/contract.ts#L4). An integer in that range fits. An ordinary number in that range could be `8.5`. Each version has two checks. The direction matters too: zero fits an integer but not a positive integer. These examples are independent evidence, not values used by the launch decision.

The last two rows reveal a limit. The bounded number admits fractions. The rebuilt positive integer doesn't. It uses a freshly constructed check, so this particular comparison can't recognize it. In a separate manual launch the rebuilt reader also worked. **Unknown does not mean incompatible.** This is a test of one family of direct required fields within one loaded copy of Effect. It doesn't handle general schemas, independently loaded copies, or arbitrary code. The Lab host still checks the provider's own output.

For each start, read `[7]` for `cart.ts`, remove it and get `[]`. Add note 9, repeat the previous request and still get `[]` without reading again. A fresh request returns `[9]`. The test checks setup calls, producer reads, rows delivered to Brief, replies and applied reports after each request. Neither unknown case started either Program.

## What changes after this review?

We tested three mistakes on disposable copies of the [first six cases](https://github.com/kamp-us/kalfa-lab/blob/919c118cfa6eca2de92666db0a7a5e0e596e6b61/lab/brief/positive.test.ts). Counting checks let both unknown cases start. Reversing the comparison turned away both stricter declarations. The producer recorder from the previous experiment caught an extra startup read in all three starts. The last one repeats a known fault. The direction and count failures are new cases.

Run `sh packages/program/run` or `sh check` with Node 26 and pnpm 12. The final seven cases include the manual comparison. No changes to the Program package or either author example. Phase 2, step 2 of 9. Keep the stricter provider and the rebuilt one. Don't rely on object identity as a general rule. The missing decision for a script author is what to do when the check can't tell: refuse or explicitly ask for a check on each read.
