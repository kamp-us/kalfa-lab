# Can the lab run Notes without the product?

Build `@kalfa/program` here first. The [previous comparison](../../experiments/notes-save/packed/README.md) translated `operations` to the old product's `inputs` and patched its runtime. That answered a compatibility question. This package must run on its own.

## Before the run

Use exactly [Notes.ts](../../examples/notes/Notes.ts) and [caller.ts](../../examples/notes/caller.ts) from the [author example](https://github.com/kamp-us/kalfa-lab/tree/95da60297b3bf525ac5809bbd9877ca985be7824/examples/notes). With only Effect installed the import fails: no `@kalfa/program`. Pack the lab code and load its compiled entry from a separate consumer. No product source, patch, alias or package download for Kalfa.

Predict milk, blank, milk returns 7, `InvalidNote`, 8. A second reader sees one then two notes. Compare each reply with actual writes and events, even without an output. A wrong ID must fail and a reordered copy must pass. Two deliveries of the same request must not save twice. A fresh request with the same text must save again.

Repeat the six [storage failures](../../experiments/notes-save/packed/failures.ts). Count accepted calls, handler runs, stored replies and applied changes independently. Refusal before admission must leave no work. An accepted call can finish on reopen without another submission. Expect tea to restore the saved result before handing out unfinished work. If so, a lost acknowledgement after the answer should not require a second handler run. A recovery lookup must never submit, even on another journal with the same name, ID and text. Keep the unresolved setup check visible.
