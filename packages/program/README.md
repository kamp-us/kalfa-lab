# Can the lab run Notes without the product?

Build `@kalfa/program` here first. The [previous comparison](../../experiments/notes-save/packed/README.md) translated `operations` to the old product's `inputs` and patched its runtime. That answered a compatibility question. This package must run on its own.

Run `sh packages/program/run` from the lab root with Node 26 and pnpm 12. The runner packs just this package and removes the build folder before it checks and runs Notes. It reuses the build dependencies, so this checks the packed exports, not a fresh consumer install. The first run gave `7`, `InvalidNote`, `8`. A second reader saw both notes, and a new host on the same in-memory journal did too.

The [tea machine](src/internal/machine.ts) takes an operation directly. A tea command runs the [Effect handler](src/internal/execute.ts). Its result carries either the declared refusal, or the checked answer with writes and events. Tea owns the journal, outstanding commands, checkpoints and recovery. The [test host](src/lab.ts) supplies clients and looks up answers. This host supports one writer. For [configured Programs](../../lab/startup/README.md), pass the declared startup arguments to `open` and supply the same values when reopening. They’re recorded with the notebook, not inferred from the latest operation. The Lab host can [recover one Tool read during creation](../../lab/tool/README.md). No operation Tools, transport or migration.

## Can missing Save stop an import?

Yes, if the Program and its libraries [register the work](test/Import.ts) with `Program.addInitializer`. The callback still runs to build the handlers. [The experiment](initializers.md) measures file reads and journal calls on a first open and a broken update. Both counts were zero for the registered import. A direct file read in JavaScript still ran.

## What recovery did

The [six failures](test/failures.ts) use an in-memory journal. The caller sees the failing adapter. A separate reader counts records in the underlying journal. The last column counts visits to the Save handler across both hosts. We check the count before and after retrying on the stopped host and before and after looking up the result on reopen.

| Where storage failed | First answer | Notes on reopening | Handler runs |
| --- | --- | --- | --- |
| Before the input | `NotAccepted` | none | 0 |
| Before the answer | `OutcomeUnknown` | 7 | 2 |
| Wrote the answer, lost the acknowledgement | `OutcomeUnknown` | 7 | 1 |
| Applied the answer, lost the acknowledgement | 7 | 7 | 1 |
| Before confirming the command | 7 | 7 | 1 |
| Applied the answer, then couldn't read the journal | `OutcomeUnknown` | 7 | 1 |

[Can confirmed the order](https://github.com/kamp-us/kalfa-lab/pull/3#discussion_r5063667480), including after a checkpoint. `loggedCmd.restore` itself is experimental. This run pins npm's `@kampus/tea` 0.44.0. Recheck the ordering and the physical handler counts before upgrading.

The previous compatibility run called the handler twice on every accepted request. Here tea applies a saved answer on wake before it asks `loggedCmd.restore` what work remains. Returning `null` for an answered request lets tea confirm it without rerunning Save. Removing just that check brought back the second run after the lost acknowledgement. The stored note and reply were still correct. Counting only notes would have missed it.

[Two file tests](test/restart.ts) also end a Node process immediately before or after writing the answer. The next process opens the notebook before making a call. A third process asks for 7 after saving 8. Only the missing answer required a rerun. Neither test simulates a power loss or an external side effect.

## What broke

- [A caller left](test/consumer.test.ts) after choosing 7 but before returning the note. Its wait released the lock on the notebook. The next Save chose 7 too and overwrote the first note. [The failing version](https://github.com/kamp-us/kalfa-lab/commit/bb60eafab3538b7a8a6cc8e2cc7a5886657d7e4c) reproduces this with the same command. Now the notebook holds the lock while tea works. The other Save gets 8 and both notes survive.
- [Two other failures](https://github.com/kamp-us/kalfa-lab/commit/4965308df731a183f091074997bd9b63d269d965) involved the host. It called an accepted request `NotAccepted` when asked again after a write error. It now checks storage. An independent consumer also found that an empty test ID stopped unrelated saves. The host now rejects it before dispatch.
- The first strict type check passed, but exporting Notes for another package failed with `TS2883`. TypeScript couldn't name the private Effect services or the host error in the generated `.d.ts` files. [Type-only exports](src/index.ts) fixed it without giving the caller access to those services. The runner now emits declarations and checks nine invalid uses.
- The [contract checks](test/contract.ts) caught raw resubmission creating another note in a replacement notebook. Read-only recovery checks the original notebook and call, even when another notebook already has the same ID and text. The host can still reject a missing handler only **after** running the setup callback. It opens no journal in that case.

- [Two more failures from review](https://github.com/kamp-us/kalfa-lab/commit/861310971f372126b469a76c3cfb908ea1b1c811): a second Save waited behind the first with `milk`. Its caller stopped waiting and reused the input object for `rice`. The notebook saved `rice`. Now the host encodes a copy when the Effect runs, before it queues the request. This does not freeze an object when the caller merely constructs an Effect.
- After a write failed, looking up the same request with different text returned `OutcomeUnknown` until reopening. The journal already showed which text was accepted. Now the host reports `RequestConflict` for a known mismatch even before the answer exists. When it cannot read that journal, the outcome stays unknown.

## What the first checks missed

The first overlapping Save test sorted the returned IDs. Swapping which caller got 7 and 8 would still pass. The first request is already waiting at the journal before the second starts, so the test now checks each caller in order. Reversing the two promises in a temporary copy fails only the distinct-request case, as it should. The storage failure tests also compare the full journal entries around a repeated request, not just counts. The no-output case still emits `saved`. It doesn't establish event independence by itself.

## What to keep

Keep the small tea machine and the separate wait for each client. The caller gets the applied answer, even without a shared output. After 65 saves and a checkpoint, repeating the first ID returned 7. Changing the text gave `RequestConflict`. Neither added a record. This model keeps all replies, so its size grows with history. When a stopped host can't find an applied answer, it scans the journal to check whether tea accepted the request. The lab has no policy for expiring answers, copied notebooks, multiple writers or a storage driver that never returns. The test host and failure names aren't product API decisions.

## Before the run

Use exactly [Notes.ts](../../examples/notes/Notes.ts) and [caller.ts](../../examples/notes/caller.ts) from the [author example](https://github.com/kamp-us/kalfa-lab/tree/95da60297b3bf525ac5809bbd9877ca985be7824/examples/notes). With only Effect installed the import fails: no `@kalfa/program`. Pack the lab code and load its compiled entry from a separate consumer. No product source, patch, alias or package download for Kalfa.

Predict milk, blank, milk returns 7, `InvalidNote`, 8. A second reader sees one then two notes. Compare each reply with actual writes and events, even without an output. A wrong ID must fail and a reordered copy must pass. Two deliveries of the same request must not save twice. A fresh request with the same text must save again.

Repeat the six [storage failures](../../experiments/notes-save/packed/failures.ts). Count accepted calls, handler runs, stored replies and applied changes independently. Refusal before admission must leave no work. An accepted call can finish on reopen without another submission. Expect tea to restore the saved result before handing out unfinished work. If so, a lost acknowledgement after the answer should not require a second handler run. A recovery lookup must never submit, even on another journal with the same name, ID and text. Keep the unresolved setup check visible.
