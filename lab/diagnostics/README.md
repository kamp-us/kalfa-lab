# Can the caller tell two failures apart?

[Prediction](prediction.md) · [Packed caller](../../packages/diagnostics/test/overnight.test.mjs) · [Runtime changes](cases.json) · [Comparison](challenge.mjs)

Run `sh packages/diagnostics/run --challenge` from the Lab root. Use `VERBOSE=1` for the failed runtime assertions. `sh check` includes the ordinary packed tests, not the intentionally broken copies.

The first caller reports `fabsh/unknown-name`, then `fabsh/unavailable-value` at the same location with the same message. A version that remembered the first code by message and place passed the first report but got the second wrong. Checking only the text would have missed that. Changing places while keeping the code exposed a different mistake: the collector could keep the first place even when a receiving service saw the right one.

## First run and corrections

A builder and an independent consumer author got the same example and public contract in separate folders. Only the builder saw the original package. A third author prepared the runtime changes from the source without reading the caller suites. Each frozen suite used 150 nonblank lines and 30 report attempts on the original by inspection. The runner checks the line budget and limits each runtime version to 20 seconds per suite. It accepts assertion failures, not crashes, missing tests or skips.

The [first submission](https://github.com/kamp-us/kalfa-lab/commit/c585a803e53491668b11d815e5a1fcb334b1ff1b) failed the packed type check **before** the runner reached the runtime tests. The shared brief omitted a restriction. The blind consumer tried to submit a collected record directly to the service. Only `Diagnostics.report` can supply its checked argument. We ran the unchanged runtime tests separately against the packed install before correcting the type test.

| Trial | Builder | Blind consumer |
| --- | --- | --- |
| First runtime comparison | 8/8 caught | 8/8 caught |
| Original and harmless record copy | Both accepted | Both accepted |
| First combined type comparison | Blocked | Blocked |
| First type correction | Not scored | Over budget |
| Type comparison after budget fix | 2/2 caught | 2/2 caught |

The first correction added a required TypeScript comment. Removing a blank line didn't offset it. Review caught the blind suite at 151 nonblank lines. We inlined one helper and added an automatic count. It refused the old version and accepted the new ones at 150 each. The runtime tests didn't change.

The two type changes allow arbitrary arguments to `report` or allow direct service writes without the checked argument. The compiler must object to the tests that count on those calls being illegal. Neither comparison is a general proof of type safety. The separate typed Overnight example was added after the comparison and earns no points.

## What changes after this review?

Keep the two codes at one place, the independent receiving service and the direct-write rejection. The [reader's earlier miss](../fabsh/README.md) prompted a test for `any`. Both consumers rejected it after the expectation fix. [Overnight's silent repeat](../flow/fom/README.md) prompted a check at the receiver: both suites caught delivery of an invalid report even when the caller still saw failure.

For the next contract, spell out which values callers may read but cannot submit. Don't keep the assumption that a collected report can be sent straight back. If a later design adds related locations, hold the primary location and message fixed and swap only the related ones. Today's format cannot express that test.
