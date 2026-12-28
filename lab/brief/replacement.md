# Does Brief still see my notebook after Notes reopens?

The caller wants one thing: **keep Brief running, reopen Notes, then see the next edit without changing Brief.** An editor who makes that edit can check the next report. Brief gets rows, not the editor's history.

## What can we remove?

The [first attempt](https://github.com/kamp-us/kalfa-lab/blob/86da3a8fda02f1ff36fae06ee006e4bc630acd30/experiments/brief-script/replacement.md) answered a question about a product test host. It used a different Brief. Remove the product checkout, shell, actor names, process ledger and adapter. Keep only the change of reader between calls. Use [Lab Brief](Brief.ts), [Lab Notes](../../examples/notes/whole/Notes.ts) and the packed Lab Program. The test owns the choice of reader. It isn't a proposed binding API.

[Chief 2's replacement](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/replace/test/replace.test.ts#L298-L339) forgot a Save. Read, not rerun. [Lost Archive](../whole/lost.test.ts) tried the same request in another notebook. Reuse its [lost-reply child](../whole/lost.ts) to get real unfinished caller receipts, not invented IDs. The earlier comparison also taught us that a read from B and recovery from A can look like reading a full copy. Keep that case.

## Prediction before the Lab-only run

Start with two notes about `cart.ts`. Lose the reply to Archive after the answer lands. Read once, close Notes, then reopen the original, move it, open an independent book with the same requests, open a full copy, or read one book and recover from the other. Check both note choices. Each version gets three fresh reviews, a repeated request, one later edit to the original and the same lookups.

Expect the old answer and identical rows to miss a full copy. The first fresh scan after the later edit should expose it. The repeat should preserve the earlier report without reading again. A move should pass. Ask a fresh reviewer what else could fool that check. If the existing reader can't support this without changing Brief or borrowing the product, record the missing promise rather than add a mechanism.
