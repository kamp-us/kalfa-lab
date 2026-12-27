# Can a broken Notes import a file before Kalfa detects a missing Save?

Keep the ordinary [Notes callback](../../examples/notes/Notes.ts). It takes no state argument. `Program.addInitializer` belongs in the design. The question is what waiting to run its body buys us, not whether a compiler can see the result of arbitrary JavaScript.

## Result

Keep `Notes.implement` as a callback. [Notes and Policy](test/Import.ts) can share a notebook without passing state to `implement`. Notes uses the same private `insert` function for import and Save. Policy registers its own check inside `State.Struct`. Only Save emits a `saved` event.

[The test](test/initializers.test.ts) removes Save after both registrations. The counts below cover the failed attempt only. The two files are real. The journal is in memory, with a counter on every driver method.

| What the broken callback did | Callback runs | File reads | Journal calls |
| --- | ---: | ---: | ---: |
| Called its own JavaScript file reader | 1 | 2 | 0 |
| Looked up the host's reader [before the fix](https://github.com/kamp-us/kalfa-lab/commit/c7ee5c2076669416f3e1f43a1e21a756292e0e26) | 1 | 2 | 0 |
| Looked up the same reader after the fix | 1 | 0 | 0 |
| Registered both initializers on a new notebook | 1 | 0 | 0 |
| Registered both in a broken update to a live notebook | 1 | 0 | 0 |

The original writer kept cart 7 and login 8 and saved milk 9. Moving validation after startup in a temporary copy read both files on a new notebook. On a live notebook it read the journal four times without changing the log. Checking only the final log would have missed that. Returning copies of notes and the active list passed.

[Construction](src/internal/initializers.ts) gets the state path and a place to register work. It no longer inherits the host's file reader through `Effect.serviceOption`. [The host](src/lab.ts) checks the returned handlers before starting tea. This protects registered work. It cannot check a callback's return value before entering it or prevent direct JavaScript from reading files.

[An independent test](test/open.test.ts) caught a getter that switched Save during initialization. [The first version](https://github.com/kamp-us/kalfa-lab/commit/67ffec80972b873255166851aeeb8c437592273a) returned 7 but stored `replacement` instead of `milk`. Now the host calls the function it checked. Holding an initializer also held the opening, and a malformed output never displaced the old writer.

## What survives reopening

The [tea machine](src/internal/machine.ts) starts one creation command. Both initializers share staged cells. A rejected Policy left one pending command and no notes or issued IDs. Opening with no initializers couldn't skip it. A retry with a blank line got `InvalidNote` before Policy ran. Correcting the files then imported rice 7. No extra notebook was created. TypeScript inferred both failures and both services, including the library's `Rules`. Save still declares only `InvalidNote`.

A completed import did not read changed files on reopen. A new notebook did. [Losing the acknowledgement](https://github.com/kamp-us/kalfa-lab/commit/b3e727559b4fa3f8d5ae9d74d9221c670a83cd26) after the journal kept the import originally made reopening read both files again and fail on a changed policy. The first open now reports `StoreFailed`. On reopen tea applies the stored answer before retrying the unconfirmed command. Checking `logState` then sees the completed cells. Reopen returned cart and login with zero file reads and one confirmation.

That check costs a state lookup when tea hands out the creation command. This experiment saves the whole result, not each read. Until the result survives, retry can read different files. The reader is an ordinary Effect service, not a durable Tool.

## What happens if the program changes while creation is pending?

**Open decision.** The original test removed every initializer. That proves the host notices an empty list, not that it remembers which work it owes. The [replacement probe](test/replacement.ts) uses an in-memory file service with two notes and a policy that always says no. After `PolicyRejected`, try a different implementation of the same Notes declaration, then return to the original. Run `sh packages/program/run --replacement`.

| Replacement | Replacement opens? | Original on return | Original reads on return | Recorded creations |
| --- | --- | --- | ---: | ---: |
| No initializers | No | `PolicyRejected` | 2 | 0 |
| One unrelated initializer | Yes | Empty notebook | 0 | 1 |
| Two unrelated initializers | Yes | Empty notebook | 0 | 1 |

Each case had one birth. Even matching the original count of two jobs did not protect the unfinished import. This is an all-or-nothing result **within one attempt**, not preservation of the original import across code changes. The probe reports what happens without making it a requirement. We haven't decided whether a replacement may finish an earlier attempt. No production software is involved.

## What did the review catch?

Reading a handler once is enough. I also required outputs to be own properties, which broke a class with a perfectly valid inherited `active` getter. [The regression](https://github.com/kamp-us/kalfa-lab/commit/e9a07034d39fd4299bb53c164e9b21e0f59f401b) failed with `Missing output: active`. The host now reads the getter once, checks that it returned an Effect, and uses that same Effect before and after Save.

I had tested six ways storage could fail during Save, but only one during creation. The [creation tests](test/initializers.test.ts) now interrupt the extra journal read and each side of writing the answer, applying it and confirming delivery. All seven return `StoreFailed` instead of a client. A failure reading state reports `load`; an append failure reports `save`. With no saved answer, retry reads both files and observes the new policy. With a saved answer, it reads neither. Each history ends with one creation answer, one application and one confirmation.

## Can we avoid the extra journal read?

[Can suggested](https://github.com/kamp-us/kalfa-lab/pull/4#discussion_r5063668317) numbering the whole import as answer 1 for new commands. From a Git checkout with [the pre-Tool revision](https://github.com/kamp-us/kalfa-lab/commit/c6088ab631834c9dcc853c975c0434c3f9f959d8), `sh experiments/import-recovery/run` uses that pinned Program to build a temporary [alternative](../../experiments/import-recovery/numbered.patch) on the same npm tea 0.44.0. It keeps `logState` for old `init` commands. A new `import` command uses `Cmd.answers(ctx)` to save and look up the numbered answer. Both require the final applied cells before opening the notebook.

- A fresh creation used six journal reads with `logState` and two with the numbered answer. Both read the two source files. The alternative passed the seven original initializer tests and five additional write failures. The read failure after birth is specific to `logState`; the alternative never made that read.
- [The comparison](../../experiments/import-recovery/check.mjs) also uses an in-memory file service to change `cart` to `rice` and forbid the import between attempts. It checks a normal open and six write failures. Old to old, new to new and old to new all kept `cart` without rereading when the answer survived. The new build also passed with checkpoints requested after every applied message. We observed a real checkpoint before reopening after the lost application acknowledgement. This is **one complete answer**. It does not establish that a sequence of partial answers survives a checkpoint while work remains unfinished.
- As a control, the new handler also tried to read old, unnumbered answers. It reread the sources and hit `PolicyRejected` in four cases: lost answer acknowledgement, before application, lost application acknowledgement and before confirmation. The old answer had survived in all four. Don't change how an existing command records answers in place.

Keep the single `logState` path for this experiment. The alternative saves four journal reads at creation but needs two recovery paths to handle both formats. We haven't measured a user-visible delay. Nothing here decides what a different Notes implementation ought to import.

## Before the run

The [older fixture](../../experiments/notes-save/fixtures/notes/fixture.ts) collected creation work, including a [second initializer in a library](../../experiments/notes-save/fixtures/notes/policy.ts). It did not check this package's opening path. The [existing missing Save test](test/contract.ts) sees an empty log. That would miss a file read or even a read of the journal.

- Compare the same two files and missing Save with work done during construction and work registered for creation. Delete Save dynamically after both registrations, without a type cast. Count construction, actual reads at the file reader, and all calls to the journal driver, not just writes. Predict one construction in both, two reads if eager, none if deferred. A registered initializer must not run on an invalid update either.
- For a valid version expect both files to be read in order, imported notes 7 and 8, then Save 9. Change or remove both files and reopen. Expect no reads and the same notes. A fresh notebook must not inherit that success. A failure in the second initializer must expose neither a ready client nor the first initializer's changes.
- Try to disprove the broader claim. Can construction still reach a service the host provides for creation? Can ordinary JavaScript reach a file directly? Can the checked handler disappear during initialization? Keep the original no-callback check separate: a callback must run to return its functions.

Run `sh packages/program/run`. This tests the standalone lab host, not installation, a sandbox, or a guarantee that an interrupted file read runs only once.

## Follow-up prediction

Save used to run twice when the journal kept its answer but lost the acknowledgement. Now try the same cut on the full import. Once the journal holds both initializers’ changes, reopening should finish without reading a changed or newly forbidden source. Count the reads, not just the notes. A read interrupted **before** the result is saved is a different question.
