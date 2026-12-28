# When should Brief refuse a notebook?

A caller can choose between two notebooks that declare `active` as rows with numeric IDs. One will always return integers. The other will eventually return a fraction. Can the caller use the first without letting a fractional ID reach Brief from the second?

## Prediction before testing

[Chief 2 compared checks at open with checks on replay](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-contract/guard.test.ts#L44-L89) on saved requests. [A separate trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/study/reads/mended.test.ts#L14-L40) rejected wrong read answers and still worked after reopening. Read, not rerun. [Our last comparison](fit.md) found a fractional ID on an unrelated row hidden by a correct report. It didn't measure what refusing the whole provider costs when all its actual lists are valid.

Keep the same [Brief](Brief.ts) and [Notes](../../examples/notes/whole/Notes.ts) author code. Compare two choices in the test, not a new Program API:

- Before opening Brief, accept only declarations known here to guarantee integer IDs. Use the small set of concrete array and row declarations under test. Do not infer a guarantee from sample values or run the provider to make this decision.
- Admit the same typed readers but check each fresh list before delivering it. Keep the previous compile-time refusal for a string reader. Refuse a bad list with the existing `Unavailable` for this experiment only.

Predict both policies can use Notes. A decision based only on the declaration must treat two implementations of the exact same wider declaration alike. Expect the early policy to turn away useful work. Expect the later check to let both start, refuse a bad list, keep the refusal on repeat after repair and succeed on a fresh request. Compare a valid independent declaration too. Keep a wrong version that checks only the first list. Observe starts, provider visits, delivered lists, replies and reports per request. A blocked start is not four failed requests. Ask an independent reviewer for a weakness and a valid alternative before scoring.

## Same declaration, two outcomes

```ts
// Both books make exactly this offer. Neither imports Brief.
outputs: { active: Schema.Array(Schema.Struct({ id: Schema.Number, text: Schema.String })) }
```

The [test](policy.test.ts) starts with `cart.ts` (7) and `login.ts` (8). One implementation removes the login note. The other changes its ID to `8.5`. In both cases the only match for `cart.ts` is still 7. After the second request, replace both rows with `cart.ts` (9). Repeat request two, then send three.

| Check | Removal | Fraction |
| --- | --- | --- |
| Require an integer declaration before launch | no launch | no launch |
| Check each fresh list | `[7] → [7] → [7] → [9]` | `[7] → refused → refused → [9]` |
| Mistake: check only the first list | same as removal above | four successes, fraction reaches Brief |
| Mistake: silently drop bad rows | same as removal above | four successes, looks like a removal |

Both policies also worked for the [real Notes example](../../examples/notes/whole/Notes.ts) and an independently written integer declaration with the fields reversed. Those cases exercise the actual `active` output and [Brief](Brief.ts), not scripts. The early check here recognizes just the `Schema.Int` field in these known declarations. It is not a general compatibility test. It may reject equivalent ways of expressing the same guarantee. It still relies on the Lab host checking the producer's own output.

The two wider implementations in the table share one Program definition. Refusing to start prevented the bad list from reaching Brief but also blocked a book that served every request correctly. With per-read checking, each started book received three reads. A bad list caused `Unavailable` and no report. Repair didn't change the stored refusal. Only a fresh request saw note 9.

## What the checks caught

- The [first version](https://github.com/kamp-us/kalfa-lab/blob/a7bd5d1830a888077270ad648a15d6c883f52487/lab/brief/policy.test.ts#L51-L61) stopped at the decision. The revised check observes both setups and Brief's journal after the launch attempt. In a disposable copy, moving provider startup before the decision failed both blocked cases. Neither had read a row. Counting only reads would have missed that work.
- An independent reviewer suggested silently filtering the fraction versus a real removal. Checking what reached Brief alone cannot tell them apart. Keep both the provider's rows and the delivered list, plus replies and applied reports by request. In a disposable copy, substituting filtering for per-read checking failed only the fractional history: request two returned `[7]` instead of a refusal.
- The typed entry still requires a `Reader`. Removing the expected-error comment reproduced TS2345 for a string ID. This rechecks the [previous miss](fit.md), not a new finding about TypeScript.

An independent code reviewer found two mistakes that passed [all sixteen initial cases](https://github.com/kamp-us/kalfa-lab/blob/5984c7b759b6b0275bc1e64ba86da434460855ab/lab/brief/policy.test.ts). We tried each in a disposable copy:

1. Sample `book.active` before giving it to the reader check. The recorder was too late to see it. Recording inside each producer's output now catches that extra read in all 17 starts. Three other cases never start.
2. Validate only read two. Add a fifth history using the same numeric declaration. Remove the login note, then return a fraction on the third fresh read. The repeat still sees the old report. The next request should fail, but the shortcut produced `[9]`. Only this new history exposed it.

Run `sh packages/program/run` or `sh check` from the Lab root with Node 26 and pnpm 12. Twenty cases: five histories times two policies and two deliberate mistakes. Green controls mean the predicted differences were observed. No product imports, new package API, live replacement or parser.

## What changes after this review?

Phase 2, step 2 of 9. Keep setup counts, a valid removal and the identical declaration that sometimes supplies a fraction. Drop first-read sampling and silent filtering. The caller tradeoff remains: require a stronger promise before launch or allow a read to fail later. This test doesn't choose a default. A different case to try next: a provider with a narrower valid declaration expressed another way. Can we accept it without weakening the promise?
