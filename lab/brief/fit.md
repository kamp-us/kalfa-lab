# Does an output called `active` fit Brief?

```ts
using(book.outputs.active)
```

[Brief](Brief.ts) asks for rows with integer IDs and text. A caller wants to know before launch whether a reader can supply those rows. Don't read a notebook to inspect it. Keep that question separate from checking what the notebook actually supplies later.

## Before testing

[Chief 2's read trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/study/reads/reads.test.ts#L36-L49) saw a wrong type and extra data escape. [The later comparison](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/x/read-wire/read-wire.test.ts#L75-L97) refused a wrong answer. Read, not rerun. [The Lab's name check](discovery.md) started with an already typed reader. Remove that assumption. No product, parser, name resolver, or new Program API. Keep the actual Lab output and Brief's ordinary function.

Prediction: TypeScript should reject an output with string IDs. A reader offering any number should type-check even though Brief expects integers. The Lab checks the provider's own declaration. A valid first list or an empty list might hide a later fractional ID. Put that ID on a row that doesn't match the path. The report could still be correct. Compare against checking the whole value at each fresh read using Brief's existing row schema. A separately declared, compatible list must pass even if it has an extra field. Reference equality between schemas should reject a valid reader.

Use the same initial, changed, repeated and repaired requests. Observe reader entries, replies and applied reports per request. No silent conversion into an empty list. Test-only choice: use Brief's existing `Unavailable` to signal a refused list. This isn't a ruling on the right failure or on whether unrelated rows ought to block a report. Ask an independent reviewer for another mistake and a valid alternative before scoring.

## A correct report can hide a bad row

Same call, two declarations of `active`:

```ts
Schema.Array(Schema.Struct({ id: Schema.Int, text: Schema.String }))
Schema.Array(Schema.Struct({ id: Schema.Number, text: Schema.String }))
```

TypeScript sees `number` for both IDs. It accepts both readers. It rejects `string` and `string | number`. The [Lab host](../../packages/program/src/lab.ts) checks each output against the provider's own schema. `7.5` passes the second one.

The [test](fit.test.ts) runs the same four requests on each version. The first list includes note 7 about `cart.ts` and note 9 about `login.ts`. Change the **unrelated** ID. Then repair it and change the matching ID to 8 before repeating the second request. Only the fresh request should read again.

| What `active` supplies on the second read | First → changed → repeat → fresh |
| --- | --- |
| `7.5`, direct to Brief | `[7] → [7] → [7] → [8]` |
| `7.5`, check the list against Brief's rows | `[7] → refused → refused → [8]` |
| Integer `10` plus a color field, checked | `[7] → [7] → [7] → [8]` |
| String `"10"`, raw value check only (negative control) | `[7] → refused → refused → [8]` |
| Same stored `"10"`, returned as integer `10`, checked | `[7] → [7] → [7] → [8]` |

[Can caught a hole](https://github.com/kamp-us/kalfa-lab/pull/42#issuecomment-8160749124) in the first reader check. Accepting `Effect<unknown>` let both string readers past TypeScript. We narrowed `checked` to `Reader`. In a scratch compile without the expected-error comments, the wide version gave two TS2345 errors (only `using` refused those readers). The narrow version gave four (both `using` and `checked` refused them). The mixed string case deliberately bypasses that typed entry to exercise the raw value check alone.

The last pair came from an independent reviewer. Both producers accept the same stored example. One converts the string before returning rows, the other leaves it alone. Brief receives the returned values. The test records both the producer's rows and what actually reaches Brief, counts exactly three reads per version and compares the answers and applied reports by request. The repeat reads nothing. A refusal is a real `Unavailable` with no report, including on replay.

## What can we know before a read?

One counterexample can disprove a guarantee. A list with ID `7.5` is allowed by the number declaration but not the integer one. Checking that fact took no launch or read. The test uses ordinary sample values against both schemas. It does not prove that an actual provider will ever return that list.

The opposite conclusion is unsafe. Trying `7.5` and `"10"` found no difference for an output restricted to ID `0.5`. That output still doesn't fit. And requiring the same schema object would turn away a separately authored integer reader with an extra field that worked in all four requests. The extra field is still present. This is not a privacy filter.

Run `sh packages/program/run` or `sh check` with Node 26 and pnpm 12. Two declaration comparisons plus five histories. The only author change is exporting Brief's existing `Rows` from the local example so the test can check that exact schema. No product runner, parser, automatic matching or package API changes.

## What changes after this review?

Phase 2, step 2 of 9. Keep the unrelated row and the two readers of the same stored example. Drop the idea that a successful sample establishes compatibility. The first comparison succeeded at reproducing the gap, not at deciding what to do about it. The next question is whether a caller should require the guarantee before launch or accept a wider reader with a check on every fresh read.
