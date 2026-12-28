# Does an output called `active` fit Brief?

```ts
using(book.outputs.active)
```

[Brief](Brief.ts) asks for rows with integer IDs and text. A caller wants to know before launch whether a reader can supply those rows. Don't read a notebook to inspect it. Keep that question separate from checking what the notebook actually supplies later.

## Before testing

[Chief 2's read trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/study/reads/reads.test.ts#L36-L49) saw a wrong type and extra data escape. [The later comparison](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/x/read-wire/read-wire.test.ts#L75-L97) refused a wrong answer. Read, not rerun. [The Lab's name check](discovery.md) started with an already typed reader. Remove that assumption. No product, parser, name resolver, or new Program API. Keep the actual Lab output and Brief's ordinary function.

Prediction: TypeScript should reject an output with string IDs. A reader offering any number should type-check even though Brief expects integers. The Lab checks the provider's own declaration. A valid first list or an empty list might hide a later fractional ID. Put that ID on a row that doesn't match the path. The report could still be correct. Compare against checking the whole value at each fresh read using Brief's existing row schema. A separately declared, compatible list must pass even if it has an extra field. Reference equality between schemas should reject a valid reader.

Use the same initial, changed, repeated and repaired requests. Observe reader entries, replies and applied reports per request. No silent conversion into an empty list. Test-only choice: use Brief's existing `Unavailable` to signal a refused list. This isn't a ruling on the right failure or on whether unrelated rows ought to block a report. Ask an independent reviewer for another mistake and a valid alternative before scoring.
