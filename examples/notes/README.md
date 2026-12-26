# A Save you can call

Read [Notes.ts](Notes.ts) and [caller.ts](caller.ts) first. This is a proposed author experience for one operation. The lab supplies the implementation behind those imports. No change to the published package.

The declaration names four things: instance arguments, operations, events and current outputs. `save` answers one caller. `saved` announces a successful Save. `active` answers what the notebook contains now. This notebook takes no arguments. The example starts IDs at 7 to match the [first comparison](../../experiments/notes-save/README.md).

`Program.make` takes a name and exactly four maps. `Notes.implement` supplies the behavior. `State.Struct` uses the field names `ids` and `notes` as storage keys. `State.make` builds one cell, and `Sequence.make` owns the counter.

The lab also rejects extra fields at runtime, including `needs` passed through a variable whose type hides it. That's a local choice, not a decision about how the product must handle unknown fields. A host supplies a `Notebook` to the caller. There is no new way for Programs to call each other.

## Original prediction

The inline version should infer the input from the declaration without falling back to `any`. Reject missing handlers, invalid input, a mismatched event and the wrong reply type at compile time. A blank Save must fail as `InvalidNote`, leave no event and consume no ID. A failed commit must not return a note. A repeated text is a new Save, not a retry.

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

The original inline handler inferred its input. When moved to a standalone function, the unannotated parameter became `any`. The input type check caught it. The standalone version uses `typeof Text.Type` to refer to the existing schema. Omitting that annotation was an experiment, not an API requirement. [The type checks](types.ts) cover the handler input, failure, caller result and seven rejected examples. A compile-time missing-handler error is not a loader check.

## What the first check missed

The first check rejected `needs` but let the declaration grow an optional fifth map, `experimental`. It also failed when only the wording of an error changed. Now the type check compares the complete set of supported keys against the four agreed names. Adding the fifth map fails. Rewording the diagnostic passes.

The [runtime comparison](https://github.com/kamp-us/kalfa-lab/pull/1) uses the existing Kalfa binding, not this author file. Its experimental reply path left a caller waiting after a journal failure. The draft host here returns `CommitFailed` in that case. Getting the real runtime to settle the call remains open.
