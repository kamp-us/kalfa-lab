# Can the lab run Notes without the product?

Build `@kalfa/program` here first. The [previous comparison](../../experiments/notes-save/packed/README.md) translated `operations` to the old product's `inputs` and patched its runtime. That answered a compatibility question. This package must run on its own.

Run `sh packages/program/run` from the lab root with Node 26 and pnpm 12. The runner packs just this package and removes the build folder before it checks and runs Notes. The first run gave `7`, `InvalidNote`, `8`. A second reader saw both notes, and a new host on the same in-memory journal did too.

The [tea machine](src/internal/machine.ts) takes an operation directly. A tea command runs the [Effect handler](src/internal/execute.ts). Its result carries either the declared refusal, or the checked answer with writes and events. Tea owns the journal, outstanding commands, checkpoints and recovery. The [test host](src/lab.ts) supplies clients and looks up answers. This first slice supports one writer and argument-free programs. No Tools, transport or migration.

## Before the run

Use exactly [Notes.ts](../../examples/notes/Notes.ts) and [caller.ts](../../examples/notes/caller.ts) from the [author example](https://github.com/kamp-us/kalfa-lab/tree/95da60297b3bf525ac5809bbd9877ca985be7824/examples/notes). With only Effect installed the import fails: no `@kalfa/program`. Pack the lab code and load its compiled entry from a separate consumer. No product source, patch, alias or package download for Kalfa.

Predict milk, blank, milk returns 7, `InvalidNote`, 8. A second reader sees one then two notes. Compare each reply with actual writes and events, even without an output. A wrong ID must fail and a reordered copy must pass. Two deliveries of the same request must not save twice. A fresh request with the same text must save again.

Repeat the six [storage failures](../../experiments/notes-save/packed/failures.ts). Count accepted calls, handler runs, stored replies and applied changes independently. Refusal before admission must leave no work. An accepted call can finish on reopen without another submission. Expect tea to restore the saved result before handing out unfinished work. If so, a lost acknowledgement after the answer should not require a second handler run. A recovery lookup must never submit, even on another journal with the same name, ID and text. Keep the unresolved setup check visible.
