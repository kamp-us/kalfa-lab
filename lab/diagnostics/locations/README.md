# What did the command actually receive?

[Try the interactive demo](demo/README.md) · [Prediction](prediction.md) · [Author](../../../packages/diagnostics/test/overnight.mjs) · [Generic command](../../../packages/diagnostics/test/command.ts) · [Versions](variants.mjs)

Run `sh packages/diagnostics/run --demo` from the Lab root and open `lab/diagnostics/locations/demo/index.html`. Compare the same message when the name is absent and when Repair refused. Switch to Raw JSON to see the difference.

Run `sh packages/diagnostics/run --challenge` to check the tests. `--locations` runs the ordinary tests and the related-location comparison only. `VERBOSE=1` shows assertion failures on the intentionally broken versions. `sh check` runs the packed tests without the faulty copies.

In the example, a failed use points to line 11. The declaration is on line 8 and the handler starts on line 10. Swapping those two locations preserves both the primary message and the **set** of related lines. A check must compare each role with the correct location. Both suites caught this, including when only `carry` changed. The caller, not a compiler, supplied the expected lines. This tells us whether Diagnostics preserves an assignment, not whether the compiler chose the right one.

## First comparison

The builder saw the old package. A second author saw the same brief but no implementation or other tests. A third author prepared public API wrappers without access to the two test suites. All three worked separately. [Frozen submissions](https://github.com/kamp-us/kalfa-lab/commit/5311ddf2106ec3e338c79f688bb7c02d4b7dcccb) before comparison. Each suite used 200 nonblank lines of TypeScript and JavaScript and 36 report attempts on the original by inspection. The runner checks line counts and allows 20 seconds per suite per runtime version. An incomplete suite, crash or skip is not a catch.

The first combined build stopped in two **older** type tests. The old `Declared` and `Carried` assertions no longer described the narrower no-roles result. A variable annotated as `Fields` could now contain related locations that a plain declaration forbids. [Kept the exact type and used `satisfies`](https://github.com/kamp-us/kalfa-lab/commit/57943a77ecfaae929153e9ea943435bb0dddb8aa). Neither new suite changed. The blocked build has no score.

| Version | Builder | Independent caller |
| --- | --- | --- |
| Original, copy, reversed field order | All accepted | All accepted |
| Initial runtime faults | 9/9 caught | 9/9 caught |
| Weakened declarations | 4/4 caught | 4/4 caught |
| Two later faults reusing a list item | Both missed | Both missed |

The [runtime comparison](compare.mjs) replaces only `carry` and `report` in disposable copies of the installed package. List order matters, field order doesn't. The [other runner](../challenge.mjs) edits emitted JavaScript and declarations in separate copies. It replays the ten earlier faults, checks the original two type failures and weakens the link between required roles and the arguments of `carry` and `report` separately.

## What both suites missed

Two sources can both say “May refuse.” on different lines. Two different calls can also share the same line. Caching an item by either its message or its formatted location lost the other half. Both original suites accepted both faults. The [follow-up](../../../packages/diagnostics/test/equal-locations.test.mjs) caught both through the receiving service and the collector.

Independent review then found two more problems. The [boundary tests](../../../packages/diagnostics/test/report-boundary.test.mjs) run separately from the original comparison:

- **Implementation bug:** JavaScript could supply an object resembling a declaration, substitute an ordinary array schema and get an empty list delivered. Both receivers accepted it. `make` now freezes the declaration and marks it in a way that object spread doesn't copy. `report` checks the marker before using the schema. This guards ordinary callers, not hostile code in the same process.
- **Test gap:** all 26 earlier runtime tests passed a broken version that turned `[source]` into `source`. The readable rows were identical. The regression submits two sources, rejects an empty list and submits one. It checks the raw list at each receiver. Removing the declaration check and collapsing a singleton now each fail the corresponding test.

A fresh run on [the fixes](https://github.com/kamp-us/kalfa-lab/commit/3d086e6353a454fc78aad8b252dc1bd4ed516103) passed 546/546 Lab tests, including 30 packed Diagnostics tests. The reviewer independently reran the packed comparison and verified list lengths `[3, 1, 3, 1]` at both receivers with no deliveries from rejected inputs.

## What changes after this review?

[Last time](../README.md) both suites missed lost work after a rejection. This time both caught it. Keep the immediate checks and the fresh submission. Also check a one-item list before flattening it for display. Don't treat rendered rows as proof of the full record. If a compiler later provides these relationships, try swapping just its two source locations and compare each role to the actual script, not to another copy of the compiler's report.
