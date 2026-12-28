# Can one choice feed Brief and explain it to Deps?

```ts
const choice = { role: "book", actor: "mine", output: "active" } as const
```

Caller promise for this experiment: the script author chooses once. The selected output supplies [Brief](../brief/Brief.ts); [Deps](Deps.ts) can describe that launch without running the output. A new launch may resolve the same name differently. Don't silently change either half of a running launch. This is not a decision about following replacements.

## Before testing

[Chief 2's replacement trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/replace/test/replace.test.ts#L342-L376) found changed IDs or a misleading empty report after a move. Read, not rerun. [Our held inspection](README.md) kept the chosen target but the fixture wrote the link and supplied a reader separately. Even a correct listing and report could hide the wrong read.

Keep two Brief launches, drop the hold and argument adapter. Give two real Lab providers two outputs each. Resolve the selection once per launch, capture the selected output and derive the inspection facts from the same choice. No extra author declaration. Compare with resolving on every review or keeping a live pointer to the caller's edited choice. A copied but otherwise identical choice should work.

Vary holder, actor spelling, role, output and call order separately. Start with identical rows and identical links, then change the data. Check a missing actor before and after a successful launch. Reuse a request after the edit and send a fresh request. Check lookup count, provider visits, applied reports, replies and inspection after each step. The expected visits must come from the scenario, not the resolver under test. Prediction: a name and output alone can describe both launches identically; only the actual reads will tell us which instance served each. A second independent description would add a way to disagree without solving that problem.

## Before extending the comparison

The [first twelve cases](https://github.com/kamp-us/kalfa-lab/blob/3c0800c36ea3666a0a60f8a70f5b14877de74bf7/lab/deps/choice.test.ts) caught resolving again, reading a changed caller draft and saving the first list instead of the reader. Four disposable shortcuts still passed: always permit the second inspection, use the original provider for an alternate output, always print `mine` for that output, or keep only the first row. We changed one thing at a time but never crossed output with provider. We revoked only the first job's access and never had more than one row. Test both jobs separately, both providers on `visible`, and two matching notes. Try a different wrong version too: reversing the matching rows or ignoring revocation when both inspections are denied. Keep the copied launch record as the valid alternative.
