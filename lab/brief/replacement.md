# Does Brief still see my notebook after Notes reopens?

The caller wants one thing: **keep Brief running, reopen Notes, then see the next edit without changing Brief.** An editor who makes that edit can check the next report. Brief gets rows, not the editor's history.

## What can we remove?

The [first attempt](https://github.com/kamp-us/kalfa-lab/blob/86da3a8fda02f1ff36fae06ee006e4bc630acd30/experiments/brief-script/replacement.md) answered a question about a product test host. It used a different Brief. Remove the product checkout, shell, actor names, process ledger and adapter. Keep only the change of reader between calls. Use [Lab Brief](Brief.ts), [Lab Notes](../../examples/notes/whole/Notes.ts) and the packed Lab Program. The test owns the choice of reader. It isn't a proposed binding API.

[Chief 2's replacement](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/replace/test/replace.test.ts#L298-L339) forgot a Save. Read, not rerun. [Lost Archive](../whole/lost.test.ts) tried the same request in another notebook. Reuse its [lost-reply child](../whole/lost.ts) to get real unfinished caller receipts, not invented IDs. The earlier comparison also taught us that a read from B and recovery from A can look like reading a full copy. Keep that case.

## Prediction before the Lab-only run

Start with two notes about `cart.ts`. Lose the reply to Archive after the answer lands. Read once, close Notes, then reopen the original, move it, open an independent book with the same requests, open a full copy, or read one book and recover from the other. Check both note choices. Each version gets three fresh reviews, a repeated request, one later edit to the original and the same lookups.

Expect the old answer and identical rows to miss a full copy. The first fresh scan after the later edit should expose it. The repeat should preserve the earlier report without reading again. A move should pass. Ask a fresh reviewer what else could fool that check. If the existing reader can't support this without changing Brief or borrowing the product, record the missing promise rather than add a mechanism.

## What the author actually needs

```ts
const brief = yield* open(Brief, using(active), journal)
```

The [first cut](https://github.com/kamp-us/kalfa-lab/blob/a7ff407565c8712cd5a6d6bb18aa02e4d861d198/lab/brief/replacement.test.ts#L78-L80) tried to open Notes on every read. TypeScript refused it (`TS2345`): opening a notebook needs services to load the theme and can fail in ways [Brief's reader](Brief.ts) doesn't promise to handle. Replay that commit with `sh packages/program/run`.

The [test](replacement.test.ts) now opens Notes outside Brief. It gives Brief a reader that follows the current output. An Effect `Ref` is a changeable slot in the test. When Notes closes and reopens, the test puts the new `outputs.active` in that slot. One Brief stays open. Neither author changed. No script discovers or supplies that reader here.

## What the caller sees

Archive 7. Review `cart.ts`. Reopen Notes and review again. The editor archives 8 on the original and confirms it's empty. Repeat the second request. Then send a fresh third request.

| Reader after reopening | Recover original Archive | First → second → repeat → third |
| --- | --- | --- |
| Original or moved original | edit 41 | `[8] → [8] → [8] → []` |
| Independent book with the same requests | still unknown | `[8] → [8] → [8] → [8]` |
| Full copy made while closed | edit 41 | `[8] → [8] → [8] → [8]` |
| Independent book, recovery still on original | edit 41 | `[8] → [8] → [8] → [8]` |
| Original, caller reads again before repeating | edit 41 | `[8] → [8] → [8] → []` |

Run the same six cases with 8 archived first. The remaining note is 7 and the old edit is 42. The independent book can answer its own caller. A successful lookup of one old answer doesn't tell us whether we'll see the next edit. That's a limit of the evidence, not a defect in recovery.

The earlier reviewer asked us to read from one book and look up the answer on another. Recording both visits distinguishes that from a full copy. A fresh reviewer suggested trying an unnecessary read on repeat. The faulty caller reads before replay, yet receives the same reply and leaves the same Brief journal as the valid caller. Only the Notes output recorder catches it. The test checks exact visits at each step and all three applied reports. These observations belong to the test, not the Brief API.

Review also exposed a hole in the [first passing version](https://github.com/kamp-us/kalfa-lab/blob/172d6fda2ad02faead934027cb487ce429b6cf86/lab/brief/replacement.test.ts#L132-L140). In a disposable copy we made Brief hold back the first event and emit both on the second request. The old test accepted it for `reopen after Archive 7`. The new one rejected the empty first event list. Check reports against each request immediately, not just the final list. This is a comparison of the replacement test alone, not a claim that all other checks missed it.

Run `sh packages/program/run` or `sh check` from the Lab root. A passing control means the predicted mistake or miss was reproduced. This uses the existing single-writer Lab host, closed file journals, and no product checkout. No concurrent replacement or live room.

## What changes after this review?

Phase 2, step 2 of 9. Keep the later edit and repeat. Drop the product dependencies from the design test. The caller can change readers, but only the test knows how to supply one. Next, ask what information a script actually needs from the author to make that choice.
