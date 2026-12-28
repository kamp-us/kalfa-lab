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

## What the caller writes

```ts
const selected = choose(choice, resolve)
if (!selected) return
const brief = yield* open(Brief, selected.brief, store())
const deps = yield* open(Deps, selected.deps(access), store())
```

[The caller helper](choose.ts) takes the three fields by value. It looks up the provider once and captures the output, not a list of notes. It constructs the inspection facts from the same fields when access allows it. No extra description from the script author. Both Programs are unchanged. This is one typed slot: `role` names it for inspection. It does not select between several reader arguments or check spelling against a declaration. `active` and `visible` are already known outputs of the test providers. The function does not discover requirements, parse a script or check arbitrary providers.

## What changes after the name moves?

Two Book hosts A and B supply the same matching notes at first. Launch Brief once with `book ← @mine.active`. Give `mine` to B and launch again with the same choice. Try both a direct switch and a failed lookup while the name is absent. Both stay open. The [test](choice.test.ts) inspects each and records which producer actually runs.

| Request | First Brief | Second Brief |
| --- | --- | --- |
| `one`, after the name moves | A.active → `[7, 3]` | B.active → `[7, 3]` |
| Change A, repeat `one` | no read → `[7, 3]` | no read → `[7, 3]` |
| Fresh `two` | A.active → `[9, 3]` | B.active → `[7, 3]` |
| Change B and reverse row order, fresh `three` | A.active → `[3, 9]` | B.active → `[3, 11]` |

**Both listings still say `book ← @mine.active`.** They describe the choice, not the identity of the notebook or proof that a read happened. It's the test's recorder inside each provider that can tell the two apart. The caller can also change just the role or use an alias without changing which output runs. A missing name gives no launch, even with other providers present.

## What changes after this review?

An independent reviewer suggested a reader that caches the first answer. The first tests caught that. The builder's six later broken versions passed all twelve original cases. In the [next eighteen](https://github.com/kamp-us/kalfa-lab/blob/fe9d1593f73b5ae4086c68de54e170c26c3ea1dd/lab/deps/choice.test.ts), using A for every alternate output failed four, as did always printing `mine` for it. Always permitting the second inspection, allowing later denials through after the first denial, dropping the second row and reversing the two rows each failed eighteen. An immutable record holding the selected reader and copied fields passed all eighteen. These were deliberate changes in disposable copies. The ordinary suite keeps the detecting histories, not a score for outside implementations.

Independent review found three more shortcuts: use the last holder of a missing name, sort IDs descending, or always print `book` for `visible`. The builder tried two related mistakes: remember that a name is missing even after it returns, or always read `active` for `source`. All five passed eighteen cases. Remove and restore `mine`, change row order, and use the alternate role with both outputs. In 24 cases the five shortcuts failed 24, 24, 4, 12 and 4 respectively. The immutable record and a reader that copies returned rows both passed all 24.

**Review blocked the [24-case revision](https://github.com/kamp-us/kalfa-lab/blob/0c19b2f9f6d5426d2e0a74f5c5c2bd369757cc70/lab/deps/choice.test.ts).** Adding the failed lookup everywhere removed the direct switch. A cache that keeps the old provider until a miss failed four of the earlier eighteen cases but passed all 24. The builder tried keeping just the output or just the role until a miss. They failed four and two of the earlier eighteen, then passed all 24 too. Keep both histories. Varying the gap separately catches all three. [Lab rule](../../AGENTS.md#own-the-gaps-in-the-check): don't replace a history with a longer one when the inserted step can hide the mistake.

Each of the 48 final histories uses two providers, two Brief and two Deps instances, four lookups including two misses (one additional miss in the gap variant), eight review calls and six producer visits. Compare replies and both journals after each call, including repeats. Check each inspection separately with its own simulated access decision. These checks don't establish that every nonmatching row arrived, that another Program can discover the record on its own, or that the choice survives restart.

Phase 2 step 2 of 9. Keep one author choice, drop the separate link description. Next question: can a third-party inspector distinguish two launches with the same printed name without reading the notebook? Run `sh packages/program/run` or `sh check` with Node 26 and pnpm 12.
