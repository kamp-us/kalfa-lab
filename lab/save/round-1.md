# Does generating retry histories buy us anything?

Prediction before inspecting the independent cases. Same [Notes](../../examples/notes/Notes.ts), same single writer, unmodified tea 0.44.0. Start with [Save, blank, Save](../../packages/program/test/save.ts), [retry and conflict](../../packages/program/test/consumer.test.ts), and the [switched Save](../../packages/program/test/open.test.ts). This is a small comparison of two input sets, not a comparison against the full package suite.

**Promise under test:** a fresh request saves the exact nonblank text under the next ID starting at 7. A blank request returns `InvalidNote` without changing the list. Reusing an ID with the same text returns the original result without a new note. Changing the text under that ID gives `RequestConflict`. Treat the last two as lab behavior, not approved product policy.

**Inputs:** four fresh notebooks per strategy and version. Two calls, close the host, reopen on the same journal, one more call. Twelve calls each. The handwritten cases adapt existing examples. Generate the other four by crossing first success/refusal with same/changed text for the retry. Keep the middle save successful. No case selection based on results.

**Checks:** score the same observations twice: reply ID or error tag alone, then the full reply and a second reader’s list after every call. A missing observation, crash or timeout cannot score a detection or a pass. Run both against the real Notes, known mistakes, a harmless alternative and three new faults supplied separately without seeing either input set. Count distinct faulty versions, false alarms, misses and incomplete evidence separately. No early stopping.

I expect ID alone to miss a changed note with a correct ID. I expect the generated set to find a conflict after a prior refusal that the examples miss, but to miss a fresh save of the same text. I don't know who wins on the three unseen faults. A tie or a loss is evidence against replacing the examples. Even a win needs another task before we generalize. Keep a new method here only for a distinct detection without false alarms. Preserve a small witness for every confirmed miss outside the scored round. Don't silently change the scoring key to improve the result.

The comparison borrows [Etna's faulty versions](https://alperenkeles.com/documents/etna.pdf) and [programmable testing's separation of rules and input choice](https://alperenkeles.com/documents/programmable-pbt.pdf). It tests our application of those ideas, not the papers' numerical results.
