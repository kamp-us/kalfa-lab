# Save from the packed package

[Notes](https://github.com/kamp-us/kalfa-lab/blob/78e1c2a1d04aeabd896dac72995dc6c72856ba83/examples/notes/Notes.ts) and [its caller](https://github.com/kamp-us/kalfa-lab/blob/78e1c2a1d04aeabd896dac72995dc6c72856ba83/examples/notes/caller.ts) ran unchanged on a private build of `@kalfa/program`. The author wrote `return note`. Two callers saved `milk` and got their own notes, 7 and 8. A blank Save returned `InvalidNote` and left the notes, counter and saved events alone.

Run `sh experiments/notes-save/packed/run` from the lab root. Use Node 26, pnpm 12, `patch` and `gh` with read access to both repositories. The [script](run) downloads those two pinned files, builds and packs [the original package](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program), then builds and packs the candidate. The original fails the type check. The candidate uses the same files byte for byte. Both load the built entry from the tarball, not a workspace alias. No product checkout or published package changes.

## What happens if the write fails?

Prediction, Dec 26: a caller must finish even when the host stops. Recover a saved answer from the original step, never from the latest note or the handler's second return. A missing result does not mean an accepted Save was cancelled. Compare the caller with the actual records before reopening, and look at the notebook again **before** asking for the result.

Tea writes the answer and proposed changes together. A separate record says the changes took effect. Then tea marks the work finished. The [six failures](failures.ts) interrupt different writes. `NotAccepted` and `OutcomeUnknown` are trial names.

| Failure | First caller | What the independent reader found | After reopening |
|---|---|---|---|
| Reject the input | `NotAccepted` | No input, no handler run | Empty |
| Reject the answer | `OutcomeUnknown` | Input only | One note, 7 |
| Save the answer but lose that acknowledgement | `OutcomeUnknown` | Answer, no applied changes yet | One note, 7 |
| Apply the changes but lose that acknowledgement | 7 | Applied, no final confirmation | One note, 7 |
| Reject final confirmation | 7 | Applied, no final confirmation | One note, 7 |
| Apply, lose the acknowledgement and fail the host's reads | `OutcomeUnknown` | Applied, but only the independent reader could tell | One note, 7 |

All five accepted calls ran the body twice across reopen. Where the first answer was present, the second run deliberately returned 999. The original note and its reply stayed 7. Each accepted call left one input, one answer, one applied change and one saved event. Reopening alone finished the work. A same-ID call then returned 7 without adding a record. A new Save would have been the wrong response to uncertainty.

## What to keep

- Keep the [old single-step idea](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/candidates/joined/kalfa/Process.ts#L342-L348). The [patch](program.patch) checks the declared success or error and stores it on the original `step_ok` or `step_err`. No caller reads a live handler return. The [earlier callback](../ownership/README.md) could leave the caller waiting.
- [The independent check](independent.test.ts) compared each caller with its own saved event and applied note. It caught a handler returning the wrong ID and accepted a reordered copy. Overlapping copies of one request produced one note. Changing the text under the same ID failed. The runner also ran 28 existing product checks from five files.
- [The candidate types](operations.ts) keep the four declaration maps. The [test host](lab.ts) adapts this one argument-free example to the current binder and `bootLife`. The client comes from `@kalfa/program/lab`, a private test entry. It serializes calls, reads back the journal and checks the original request. No RPC, service inference or installed shell runs here.

## Can a new notebook fool the caller?

Yes. The [negative control](contract.ts) submitted the same ID to a new journal also named Notes. Both callers got 7, but there was a physical Save in each journal. That repeated the [earlier replacement failure](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/replace/test/replace.test.ts#L299-L324).

In this candidate an uncertain call carries the call ID and the original journal's first open ID. The test host can look for that answer without sending a request. The [storage checks](failures.ts) tried an empty replacement and a replacement with the same ID and text already saved as note 8. Neither lookup changed a record or returned another notebook's answer. The original journal recovered 7. Changing the text under that ID failed. `client(id)` deliberately remains a raw test submission, not a recovery API. Removing the history check in a scratch build returned the other notebook's 8. The first lookup also mistook a bare ID from JavaScript for a submission. The host now validates the reference and keeps lookup separate from submission. A bare ID or missing reference fails without writing.

The [packed contract checks](contract.ts) held a write before the change took effect. The caller could not finish early. Removing the shared output still let the callers read all three replies in reverse after reopening. That tests reverse lookup, not network delivery. An upgraded schema that required `title` got `ReplyUnreadable` without another write. Invalid input never reached Save. A bad reply, undeclared error or handler defect produced no applied note or event. Seven invalid TypeScript examples failed against the packed declarations, separate from the earlier draft checks.

## What not to ship

The lookup scans the log. A repeat after two saves and one refusal read 16 entries in two reads and appended none. This is useful evidence, not a cost target. One writer, a fenced in-memory journal and fresh host scopes only. No disk crash, network, independent writers, copied journals or history compaction. The first open ID distinguishes these histories. It is not an authorization check or a proposed production identity. No guarantee about a driver that never returns.

`OPEN` reproduces a real limitation. TypeScript rejected the literal missing handler. Removing `save` dynamically still compiled. The binder rejected that program before opening the journal, but setup had already run once. Host errors, binding, storage keys and the test entry are experimental. No approval to ship this API follows from the run.
