# Can a broken Notes import a file before Kalfa detects a missing Save?

Keep the ordinary [Notes callback](../../examples/notes/Notes.ts). It takes no state argument. `Program.addInitializer` belongs in the design. The question is what waiting to run its body buys us, not whether a compiler can see the result of arbitrary JavaScript.

## Before the run

The [older fixture](../../experiments/notes-save/fixtures/notes/fixture.ts) collected creation work, including a [second initializer in a library](../../experiments/notes-save/fixtures/notes/policy.ts). It did not check this package's opening path. The [existing missing Save test](test/contract.ts) sees an empty log. That would miss a file read or even a read of the journal.

- Compare the same two files and missing Save with work done during construction and work registered for creation. Delete Save dynamically after both registrations, without a type cast. Count construction, actual reads at the file reader, and all calls to the journal driver, not just writes. Predict one construction in both, two reads if eager, none if deferred. A registered initializer must not run on an invalid update either.
- For a valid version expect both files to be read in order, imported notes 7 and 8, then Save 9. Change or remove both files and reopen. Expect no reads and the same notes. A fresh notebook must not inherit that success. A failure in the second initializer must expose neither a ready client nor the first initializer's changes.
- Try to disprove the broader claim. Can construction still reach a service the host provides for creation? Can ordinary JavaScript reach a file directly? Can the checked handler disappear during initialization? Keep the original no-callback check separate: a callback must run to return its functions.

Run `sh packages/program/run`. This tests the standalone lab host, not installation, a sandbox, or a guarantee that an interrupted file read runs only once.

## Follow-up prediction

Save used to run twice when the journal kept its answer but lost the acknowledgement. Now try the same cut on the full import. Once the journal holds both initializers’ changes, reopening should finish without reading a changed or newly forbidden source. Count the reads, not just the notes. A read interrupted **before** the result is saved is a different question.
