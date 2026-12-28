# When should Brief refuse a notebook?

A caller can choose between two notebooks that declare `active` as rows with numeric IDs. One will always return integers. The other will eventually return a fraction. Can the caller use the first without letting a fractional ID reach Brief from the second?

## Prediction before testing

[Chief 2 compared checks at open with checks on replay](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-contract/guard.test.ts#L44-L89) on saved requests. [A separate trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/study/reads/mended.test.ts#L14-L40) rejected wrong read answers and still worked after reopening. Read, not rerun. [Our last comparison](fit.md) found a fractional ID on an unrelated row hidden by a correct report. It didn't measure what refusing the whole provider costs when all its actual lists are valid.

Keep the same [Brief](Brief.ts) and [Notes](../../examples/notes/whole/Notes.ts) author code. Compare two choices in the test, not a new Program API:

- Before opening Brief, accept only declarations known here to guarantee integer IDs. Use the small set of concrete array and row declarations under test. Do not infer a guarantee from sample values or run the provider to make this decision.
- Admit the same typed readers but check each fresh list before delivering it. Keep the previous compile-time refusal for a string reader. Refuse a bad list with the existing `Unavailable` for this experiment only.

Predict both policies can use Notes. A decision based only on the declaration must treat two implementations of the exact same wider declaration alike. Expect the early policy to turn away useful work. Expect the later check to let both start, refuse a bad list, keep the refusal on repeat after repair and succeed on a fresh request. Compare a valid independent declaration too. Keep a wrong version that checks only the first list. Observe starts, provider visits, delivered lists, replies and reports per request. A blocked start is not four failed requests. Ask an independent reviewer for a weakness and a valid alternative before scoring.
