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

## What not to ship

The lookup scans the log. A repeat after two saves and one refusal read 16 entries in two reads and appended none. This is useful evidence, not a cost target. One writer, a fenced in-memory journal and fresh host scopes only. No disk crash, network, independent writers or replacement notebook identity. The check uses the same journal throughout. A raw ID on a new, empty journal can still start a new request. No guarantee about a driver that never returns.

The loader runs the setup callback to obtain its handlers. It cannot yet reject a missing handler before arbitrary setup runs. Host errors, binding, storage keys and the test entry are experimental. No approval to ship this API follows from the run.
