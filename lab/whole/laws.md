# Can we write the refusal rule once?

[Notes](../../examples/notes/whole/Notes.ts) refuses a blank Save with `InvalidNote`. For a fresh request with no other edits, `active` immediately after the refusal should equal `active` just before it. That request should record no `saved` event. These are two separate checks. Neither forbids an attempt counter. Neither says a later Save by someone else is wrong.

## What the author writes

From [Notes.laws.ts](Notes.laws.ts), using [three test helpers](law.ts):

```ts
export const refusedSave = onFailure(Notes, "save", "InvalidNote",
  unchanged("active"),
  noEvent("saved"),
)
```

Before opening Notes, `inspect(refusedSave)` gives the operation, its original input schema, the failure tag and the two names to watch. `judge` checks a recording against the declaration. A valid success skips this law. Missing evidence for a refusal is inconclusive, not a pass. The example uses complete before/after snapshots and an event list for each request. It checks saved events, not delivery to listeners.

## Prediction before running

[The earlier refusal check](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/author/test/author.test.ts#L90-L101) checked the next ID after restart (read, not rerun). [The current Notes example](whole.test.ts) checks a blank Save, checks the journal, then repeats the refusal after other edits. [The transaction trial](https://github.com/kamp-us/kalfa-lab/pull/49) showed that a typed error alone doesn't guarantee the absence of a note. Can the *same author code* describe what to observe, check the live example and judge a saved observation without another notebook?

Borrow the separation in [Programmable Property-Based Testing](https://alperenkeles.com/research/programmable-pbt/): describe the information a check needs before choosing inputs. The earlier Search sketch watched one reader, but excluded operations with declared errors. Try one declared failure here. No new Program API or change to how refusal works.

Start with a blank Save. Save two real notes, then refuse another blank. In copies of the observations, change one text without changing the number of notes, reverse the list, inject a `saved` event alone and change both observations together. Each should fail. Keep a valid copy with new object identities. A successful Save should not count as evidence for a refusal. Missing observations should never earn a pass.

## The check that looked composable

Run `sh packages/program/run` from the root. [The Notes test](laws.test.ts) checks each real call, then closes the notebook and checks the JSON recordings again. Both runs gave pass, skip, skip, pass. The two successful Saves belong to other requests. They don't invalidate the first refusal. We also kept four compiler checks for invalid author code. The first build passed a basic type check but failed declaration generation (TS2883). Exporting a named law type fixed it without another annotation in Notes.

An independent verifier wrote tests from the same brief before seeing the builder's helpers. Asked what could vary independently, it identified a gap: **every test used the same law**. The question alone produced no new executable checks. Asked to implement its suggestions, it expanded 43 cases to 61. One deliberately wrong judge let two violations cancel each other out. The first suite missed that and the expanded one caught it. Both accepted an alternative that compared decoded Notes rows by value. Both missed a missing event list on an empty notebook, ignored text changes in the first row and automatic passes for empty notebooks. These were local copies, not bugs found in Notes.

The brief exposed only the finished law. A judge that ignored the author's choices and always checked both promises still passed all 61 cases. After the independent run, we removed each helper in turn and checked the same recordings. That caught the hard-coded judge, and the retained cases also cover the three misses above.

| Change to the recorded refusal | Only `unchanged` | Only `noEvent` | Both |
| --- | --- | --- | --- |
| Change a note's text | fail | pass | fail |
| Add `saved` | pass | fail | fail |
| Do both | fail | fail | fail |

Removing a helper still left another shortcut. A judge could respect the number of checks but always read `active` or always look for `saved`. Both shortcuts passed the first combined test. Now we hold a synthetic recording fixed and change just one name: `theme` instead of `active`, then `archived` instead of `saved`. The same recording should pass the original law and fail each alternative. Both shortcuts now fail.

**What changes after this review?** Give the verifier the parts as well as the assembled example. Change which promise the author makes, not just the data. Keep the two real calls between refusals. The runner still knows Notes, how the journal attributes events and how to trigger `InvalidNote`. This does not check every input, prove that a note was never briefly visible, or show that the same helpers work for arbitrary Programs.
