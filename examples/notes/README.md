# A Save you can call

Read [Notes.ts](Notes.ts) and [caller.ts](caller.ts) first. This is a proposed author experience for one operation. The lab supplies the implementation behind those imports. No change to the published package.

The declaration names four things: instance arguments, operations, events and current outputs. `save` answers one caller. `saved` announces a successful Save. `active` answers what the notebook contains now. This notebook takes no arguments. The example starts IDs at 7 to match the [first comparison](../../experiments/notes-save/README.md).

`Program.define` and `Notes.implement` are proposed names. `define` labels the declaration, not a running notebook. The lab helper currently only attaches the name and the draft implementation helper. A host supplies a `Notebook` to the caller. There is no new way for Programs to call each other.

## Before running

Predict that the declaration can type both the handler and its caller without repeating the input type or hiding mistakes behind `any`. Reject missing handlers, invalid input, a mismatched event and the wrong reply type at compile time. A blank Save must fail as `InvalidNote`, leave no event and consume no ID. A failed commit must not return a note. A repeated text is a new Save, not a retry.

Use the real local draft client. Verify each caller's answer separately from what another reader sees and what the host commits. Substitute a wrong return ID without changing stored state. The caller check should catch it. A copied note should pass. This is a proposal for review, not a new runtime, durable reply store or transport.

## What ran

From the repository root, run `sh examples/notes/run` with Node 26 and pnpm 12. The script installs the pinned dependencies in a temporary folder, checks TypeScript, emits declarations and runs the example.

| Attempt | Caller | Other reader sees | New event |
| --- | --- | --- | --- |
| Save milk | 7 | 7 | saved 7 |
| Save spaces | InvalidNote | 7 | none |
| Save milk, host rejects the write | CommitFailed | 7 | none |
| Save milk again | 8 | 7, 8 | saved 8 |

Returning a copy passed. Changing both returned IDs to 999 kept the correct lists and events but failed the caller check. The host simulates a failed commit. `CommitFailed` is a stand-in for this example, not the complete set of runtime errors.

TypeScript inferred the input without an explicit annotation or a `Notes.of` wrapper. Both versions compiled. The shorter one relies on the handler being inline. This does not establish the same inference for an extracted function. [The type checks](types.ts) cover the handler input, failure, caller result and six rejected examples. A compile-time missing-handler error is not a loader check.

Next test after author review: run this same author file against a candidate product implementation. Keep the caller's answer independent of `active`, including a version with no outputs. The [first experiment](../../experiments/notes-save/README.md) remains the historical baseline.
