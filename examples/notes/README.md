# A Save you can call

For the complete application, read [the Notes author file](whole/Notes.ts) beside [its typed caller](whole/caller.ts) and [follow a retry](../../lab/whole/README.md). The rest of this page describes the earlier [Save example](Notes.ts) and [caller](caller.ts). This is a proposed author experience for one operation. Notes imports `@kalfa/program` directly. This requires a private experimental build. The unmodified package does not yet support this API.

Run `sh packages/program/run` for the [standalone package](../../packages/program/README.md). It builds here. Neither the author file nor the caller changes.

The older `sh examples/notes/package` compares against the product. The unmodified build fails the type check. The private build runs Save, compares what each caller received with the stored notes and events, and reopens the notebook after six storage failures. See [what the caller could tell](../../experiments/notes-save/packed/README.md). Use `sh examples/notes/run` for the older simulated host.

The declaration names four things: instance arguments, operations, events and current outputs. `save` answers one caller. `saved` announces a successful Save. `active` answers what the notebook contains now. This notebook takes no arguments. The example starts IDs at 7 to match the [first comparison](../../experiments/notes-save/README.md).

`Program.make` takes a name and exactly four maps. `Notes.implement` supplies the behavior. `State.Struct` uses the field names `ids` and `notes` as storage keys. `State.make` builds one cell, and `Sequence.make` owns the counter.

`Program.Client<typeof Notes>` is the caller's view. `Program.Handlers<typeof Notes>` describes the operations and outputs the author returns. The compiler checks the implementation against that type without requiring an annotation on the author’s return value. Both agree on the input and the note. Only the caller can receive a host error. The [RPC comparison](rpc-shape.ts) borrows Effect's types internally, without adding its call options to Kalfa.

The lab also rejects extra fields at runtime, including `needs` passed through a variable whose type hides it. That's a local choice, not a decision about how the product must handle unknown fields. A host supplies a `Notebook` to the caller. There is no new way for Programs to call each other.

## Original prediction

The inline version should infer the input from the declaration without falling back to `any`. Reject missing handlers, invalid input, a mismatched event and the wrong reply type at compile time. A blank Save must fail as `InvalidNote`, leave no event and consume no ID. A failed commit must not return a note. A repeated text is a new Save, not a retry.

Use the real local draft client. Verify each caller's answer separately from what another reader sees and what the host commits. Substitute a wrong return ID without changing stored state. The caller check should catch it. A copied note should pass. This is a proposal for review, not a new runtime, durable reply store or transport.

## What ran on the simulated host

From the repository root, run `sh examples/notes/run` with Node 26 and pnpm 12. For this earlier comparison only, the script changes the package import to `./lab.ts` in a temporary copy. It installs pinned dependencies, checks TypeScript, emits declarations and runs the example.

| Attempt | Caller | Other reader sees | New event |
| --- | --- | --- | --- |
| Save milk | 7 | 7 | saved 7 |
| Save spaces | InvalidNote | 7 | none |
| Save milk, host rejects the write | CommitFailed | 7 | none |
| Save milk again | 8 | 7, 8 | saved 8 |

Returning a copy passed. Changing both returned IDs to 999 kept the correct lists and events but failed the caller check. The host simulates a failed commit. `CommitFailed` is a stand-in for this example, not the complete set of runtime errors.

The original inline handler inferred its input. When moved to a standalone function, the unannotated parameter became `any`. The input type check caught it. The standalone version uses `typeof Text.Type` to refer to the existing schema. Omitting that annotation was an experiment, not an API requirement. [The type checks](types.ts) cover the handler input, failure, caller result and nine rejected examples. The separate RPC comparison has three more. A compile-time missing-handler error is not a loader check.

## Earlier compatibility check against the product

Use `gh` with access to `kamp-us/tea-fabrika`, `patch`, Node 26 and pnpm 12. The runner builds and packs [the pinned package](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program) in a temporary folder. It lacks `Sequence`, `Program.Client`, `State.Struct` and the new author signatures. Then the runner patches only that copy, packs it again and checks the same consumer files byte for byte.

The private host returned `OutcomeUnknown` when the notebook accepted Save but the attempt to write its answer failed. Reopening finished the Save before the caller asked again. Calling it a failed commit and starting a new Save would risk a duplicate. If the journal showed the change had taken effect, the caller got the original note even after confirmation failed. These host error names are proposals.

## What the first check missed

The first check rejected `needs` but let the declaration grow an optional fifth map, `experimental`. It also failed when only the wording of an error changed. The simulated draft’s [type check](types.ts) now compares all supported keys against the four agreed names. Adding a fifth map fails. Rewording the diagnostic passes. The [packed comparison](../../experiments/notes-save/packed/contract.ts) rejects `needs` specifically. Its no-output test still emits `saved`, so that test alone does not prove Save works without events.

The [earlier runtime callback](../../experiments/notes-save/ownership/README.md) left a caller waiting when the journal failed. The [packed comparison](../../experiments/notes-save/packed/README.md) uses this author file and reads the original answer from the journal. It tests one writer in memory, not a deployed product.
