# When did login disappear?

[Notes](../../examples/notes/find/Notes.ts) adds Search and Archive to [the original Save example](../../examples/notes/Notes.ts). The [original comparison](https://github.com/kamp-us/kalfa-lab/blob/fefafd21c4ccf475bf4951b5c5431a708946e36f/examples/notes/find/Notes.ts) kept the Save body unchanged. The current author example uses `new InvalidNote()` for a blank Save. Program is unchanged. Run `sh lab/run find` from the repo root with Node 26 and pnpm 12. [Prediction](prediction.md) · [Checks](check.ts) · [Cases](privacy.test.ts)

The experiment keeps its original `find` folder and command. During review we renamed the operation to `search`: it returns **all** matches, not one note or `null`. Its result and the shared `active` output both use `NotesList`, an array of notes. [The caller test](notes.test.ts) searches for `milk` and gets `milk` and `milk tea`, while the reader still sees `bread` too. Tests start with fresh journals. They don't migrate earlier `find` requests.

## The two views that fooled the simpler checks

Three clients share a notebook. One searches for `cart`. A second archives `login` after Search reads but before the first client receives the reply. A third watches `active`. In the faulty version the delivery code shows the search result to that third reader too early.

| Reader sees | Without Search | With faulty Search |
| --- | --- | --- |
| Start | 7, 8 | 7, 8 |
| Before Archive | 7, 8 | **7** |
| Archive 8 | 7 | 7 |
| Release reply | 7 | 7 |
| Repeat Archive, refused | 7 | 7 |
| Save login again | 7, 9 | 7, 9 |

Strip away the timing and both recordings say `[7,8] → [7] → [7,9]`. Comparing only the visible changes between the same editor actions catches the early disappearance without treating a repeated list as an edit. The comparison uses full rows. IDs here are just shorthand.

## What each check caught

Four queries (`cart`, `login`, empty and `absent`) × two Archive targets × ten versions = 80 pairs, 160 fresh notebooks. Each pair runs the same edits with and without Search. All checks use the same observations. These are counts of affected cases, **not** distinct bugs.

| Planted delivery mistake | Visible differences | Last list | Distinct lists in order | Changes by action | One explicit expected history |
| --- | ---: | ---: | ---: | ---: | ---: |
| Show matches and immediately restore the list | 6 | 0 | 6 | 6 | 6 |
| Show matches until Archive | 6 | 0 | 4 | 6 | 6 |
| Briefly restore the old list on reply | 8 | 0 | 8 | 8 | 8 |
| Merge missing matches back into the list | 4 | 0 | 4 | 4 | 4 |

The [independent cases](challenge.ts) supplied the last fault and a harmless refresh. It only brought back a note when the query matched the archived row. The original and both harmless variants passed. Empty searches that forwarded the entire current list were indistinguishable by value. The checks don't prove a private message never went to the wrong recipient.

- An empty reply was wrong six times. Only the reply check caught it. It compares against the notes at read time, not the list after Archive.
- Freezing the reader on both sides fooled the paired check. Checking that edits reached the reader caught it in all eight cases.
- Blanking the screen during Archive on both sides failed the explicit history but not the paired Search check. It is a real display error, just not one caused by Search.
- Dropping a repeat, losing a stage, changing the edit target or losing the answer gave `inconclusive`. Each complete pair gave the same answer after JSON serialization.

**Keep the one-notebook history for this fixed example.** It needs one run instead of two and caught the same 24 visible differences. Use the paired comparison to ask if Search caused a change. It avoids having to predict every legitimate edit, but it cannot prove that edits worked. Don't add either checker to the runtime.

## What the Save review changed

[Swapping Save recordings](https://github.com/kamp-us/kalfa-lab/pull/5) gave credit to the wrong version. For Search, I tried a different mistake: send the private results of an empty search to the other reader instead of refreshing the public list. The test counted which list object the simulated route passed on before copying it. The private list went through once in the faulty run and never in the ordinary run. **All six value checks passed in both.** These checks detect visible changes, not who received a message. Counting references in this planted example is not a way to trace messages over a network.

Independent review caught another way to hide the early disappearance. Replace the first batch of deliveries in the search notebook with the first batch from the notebook without Search. Both were sequence 1. The checker still scored the pair. Also, changing the recorded list in place changed the receiver's supposed independent snapshot, and editing a recorded Archive target changed the expected target. [All three tests failed before the fix](https://github.com/kamp-us/kalfa-lab/commit/9848d5a427bd5e30b712fb2c0e8f92dccce01178).

The test now assigns a pair ID before either notebook opens. Each batch and delivery identifies the pair, side and editor stage. A recording no longer shares the requested edit or the receiver's final snapshot. This catches accidental substitutions, not someone rewriting the labels and contents together.

One more mistake survived the original 13 tests: removing `!` from `!active.some(...)` in [the independent fault](challenge.ts) duplicated surviving matches instead of restoring archived ones. The total was still four. We now check which searches were affected and which rows returned. The altered version fails on `cart`, Archive 7. None of these follow-up cases changes the original 80-pair score.

## Which part is real?

The [host](../../packages/program/src/lab.ts) runs [the standalone tea machine](../../packages/program/src/internal/machine.ts) on a fenced memory journal. [The direct test](notes.test.ts) checks seven new calls against their seven applied answers. On reopen, retrying the original Search returned login 8. A new Search returned an empty list. Retrying the successful Archive still succeeded. A new Archive returned `NotActive`. Neither retry added a call. Search made no cell writes and emitted no events, **but its query and reply are journaled**. This is not authorization or confidential storage.

[The observer](observe.ts) holds delivery after the real Search finishes. The reader receives copies of a real client's `active` output plus any [planted changes](versions.ts). This is a local stand-in, not a subscription, a network or a screen. It cannot see changes that did not reach that receiver. We did not race two writes.

## Challenge the strongest reader check

On a disposable copy, [make Search emit a false `saved` event](false-event.patch) for each match. All 12 original delivery tests still passed. Only the journal check failed. The four extra review tests also pass on this altered version. Preserve the small direct check separately from the paired experiment.

```sh
tmp=$(mktemp -d)
git archive HEAD lab packages/program examples/notes | tar -xf - -C "$tmp"
(cd "$tmp" && patch -p1 < lab/find/false-event.patch && sh lab/run find)
# Expect one failure: an extra saved event for login 8. No changes to the checkout.
```

The initial 13-test run with cached dependencies took about 1.5 seconds. The standalone build before initializers passed the same cases. No new dependency or runtime code. For Undo, keep the action a person prepared, then change the notebook before they use it. Check which edit was targeted, not just how many changes were undone or which notes remain.
