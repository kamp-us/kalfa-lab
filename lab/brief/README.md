# Can Brief change notebooks without changing its code?

```fabsh
desk with { book: @mine } as one
desk with { book: @other } as two
```

Both notebooks have the same three notes. Two mention `src/cart.ts`. Brief should report IDs 7 and 9 for either notebook. Archive 7 in just one. The next scan of that book should report 9. The other should still report 7 and 9. Neither scan should read the other notebook, even when the reports would be identical.

## Before the independent challenge

This is a replay of a local experiment, not a blind prediction. Two things already worked separately: a typed reader in the Lab and a role supplied by a script in the product test host. The latter needed an adapter. The initial checks caught a swapped reader and stale rows. They accepted a copy. A first comparison of entire reports was wrong: different jobs have different senders. Check each origin rather than demanding identical envelopes.

The [earlier replacement test](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/replace/test/replace.test.ts#L298-L339) showed that copying visible notes doesn't copy a notebook's request history. [The editor test](../whole/switch.test.ts) checked which notebook received a delayed edit. Both tests were read for this comparison. Here even a correct, read-only report can hide an extra visit to the wrong book.

Compare checking each report alone with checking the reader and report together. Ask an independent reviewer for a mistake and a harmless change. Give each the same two books and scans as the original. Expect the second check to catch at least one mistake the reports miss and to accept the harmless change. Keep the first result if that fails. This tests source selection, not what happens to an outstanding call during replacement.
