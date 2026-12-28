# Can a failed Save count as an attempt without saving the note?

A caller saves a draft. The Program counts the attempt, then uses `Effect.tx` to save the note and clear the draft. Clear fails after writing. The caller loses the answer. After restarting, the same request should get the original typed error. We want one attempt, the old draft, no note, no `saved` event and ID 7 still available. A fresh request should count again.

This is a proposed change, not today's promise. [The current test](../../packages/program/test/consumer.test.ts#L179-L213) refuses a Save *after* it has written. It expects no note, even without an explicit transaction. If we keep changes outside `Effect.tx`, that test should fail. Do not change it.

## Before the first run

These predictions were recorded locally before the scratch trial, not blinded or committed ahead of it. Keep both sides of the answer append, with and without an event outside the block. Exit before the append: expect two handler entries. Exit after: one. Look at the answer, the actual saved changes, the next ID and another restart after a fresh request. An empty notebook alone would let us lose the attempt too.

- Compare a nested Save with a plain one inside the same outer block. They should agree.
- Remove the outer block. Move the failure past the block. Catch an inner failure inside the block. Compare each with a normal success.
- Try keeping an event from the failed block, and dropping all events on refusal. One needs an event inside the block to catch it. The other needs one outside.

## What the earlier checks left open

Read, not rerun: [a failed Save in memory vs on disk](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/author/test/author.test.ts#L269-L306) discarded the whole edit. [A private counter](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/edits/test/controls.test.ts#L218-L269) gave out 1, 2, then 1 after restart because the store missed its writes. [Nested transactions](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/upstream/tx/03-failure.test.ts#L15-L53) shared one set of changes. Here only the temporary working copy uses a `TxRef`. The [Lab restart check](../../packages/program/test/restart.ts) cuts around a successful Save. We also cut around a refusal that should keep just part of the work.
