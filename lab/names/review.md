# How a caller saved a note and still said “unbound”

The [first review build](https://github.com/kamp-us/kalfa-lab/tree/d86e094871ecc772d9c0e82a82cd7cef8fdb7588/lab/names) passed 623 checks. Both independent suites caught eight altered routes. Then a reviewer found a case neither suite could catch. The next question for the Lab is how to check a recovered answer without missing extra work.

## 1. Test the refusal after it could succeed

[Can asked us to try sending an unbound request](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8240085711). The brief told both authors to skip that send. The same instruction also ruled out writing that fault. A blind author can challenge an implementation and still share the builder’s bad premise.

I tried a caller that retained an unbound request, tried the name again at delivery, saved the note in D and returned `unbound`. All 12 initial names tests passed. The [new case](recipients.test.mjs) tries the rejected ID after a binding and a reopen, then again after a successful Save and another move. Scout and Noor both expose the leak. There is no retry of a delivered request here.

A fresh reviewer then noticed both attempts ran when there was nothing else waiting. Sending the first *other* pending Save early and still replying `unbound` passed all 72 focused tests. The final receipt could look right after the legitimate send. I also tried dropping the last pending Save only if two were waiting. That passed the same 72. The [new cases](pending.test.mjs) check every release with one and two requests waiting. The first fault failed all four cases immediately; the second failed the two with another caller's private Save waiting. The original empty-queue checks still run.

**Change:** For the next recovery example, keep the first refusal, let something else succeed, then try the original ID again with a different request still waiting. Count handler entries separately from durable answers. It costs an extra attempt and one more observation. High confidence for detecting stale choices, no evidence yet for a lost reply. Success means the builder catches the fault before a reviewer supplies it.

## 2. Run the law against extra work, not just a wrong destination

[Can found an extra Save could pass](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8239948303). I added a Save in B with a fresh ID when the project delivered `ada`. All 12 initial tests passed. Both routing suites already checked full lists, but neither ran this particular sequence. The reusable law filtered out the extra ID. It also called a [leaked unbound request](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8239980601) inconclusive, even with complete evidence.

The [new law](Save.laws.ts) compares every flow’s preparations and every notebook’s receipts against a complete caller plan. Preparation order can differ from delivery order. A request can have no notebook. Its preparation must still exist, with no delivery. A journal that was never read isn't an empty journal. The comparison requires complete evidence. A missing store makes the entire recording inconclusive, even if another store looks wrong. This limits its use for partial histories. This works because these stores start empty and no one else writes to them. It would be wrong to count all other work in a live room as a violation.

After the first two findings, separate [builder](law-builder.test.mjs) and [blind](law-blind.test.mjs) suites tested the law itself. Both caught all seven [changes to the evidence](law-variants.mjs) and accepted the original and copied observations. Each suite had 100 nonblank lines, 32 verdicts and 20 seconds per version available. These are follow-up checks. They don't improve the original discovery scores.

The [previous retro](../retros/first-six.md) called for one ordinary command to catch a known mistake. I tried a different one in a disposable copy: only the *second* attempt to send an unbound ID wrote to B under a *new* ID. `sh check` stopped on both callers. A harmless change copying the prepared request through JSON instead of `structuredClone` passed 683 tests. No CI job or executable Git hook runs this automatically here. `sh check` runs the ordinary regressions, not the deliberate variants. Use `sh packages/program/run --names` for those.

## 3. Check the input the Program actually accepts

The follow-up brief also excluded empty text. [Can pointed out](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8240130528) that Prepare accepts it. A held empty string made a wrong delivery of a different request inconclusive. A space or tab didn't. The [new checks](empty.test.mjs) keep all three preparations legal. The law uses Prepare’s text schema. One builder assertion treated empty text as malformed; it now supplies a number. Sending the blank note to Notes would test `InvalidNote`, not name resolution.

**Change:** Before freezing a brief, compare each exclusion against the public declaration. Ask the verifier for one legal input the brief left out. Low cost when declarations are small. This would not establish that a person finds the API easy to learn.

## 4. Empty note text is legal here. An empty address isn't.

[Can found the reverse mismatch](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8240425053): `bind` accepted an empty string even though the law required a nonempty notebook ID. Starting with C, binding `""` replaced C with `""` immediately and after reopen. Both names had the same problem. The scenario runner always supplied real notebook IDs, so the original comparison never tried this input.

The [binding and destination](Flow.ts) now use the same nonempty string schema. Only an unbound preparation or empty state uses `null`. The [journal check](bind-history.test.mjs) confirms that the rejected request never entered the flow. After reopening, the old choice is still C. A corrected bind to D with the same request ID succeeds. This experiment starts with fresh journals. It doesn't migrate old invalid data or establish that every nonempty ID points to a real notebook.

The [builder](bind-builder.test.mjs) and [blind verifier](bind-blind.test.mjs) each had 70 nonblank lines, eight host opens and 20 seconds per version. In a separate comparison both rejected the original and four other faults: accepting `null`, skipping validation on `other`, trimming IDs and always writing to `notes`. Both accepted a minimum-length check as well as the proposed schema. A UUID-only version caused a typed `NotAccepted` to escape each test. [First round](https://github.com/kamp-us/kalfa-lab/commit/6c55c8874b02a4f973fc63db77ad1953477f4e0a): five catches, one error, no credit for that error. After checking the typed outcome explicitly, both caught all six. The packed command keeps the tests, not the disposable source rewrites.

**Change:** Test a declared operation directly when the normal caller supplies only known-good values. Confirm both an accepted call and a rejected call in the journal. A first scratch search for the rejected ID missed even the accepted baseline because the journal encodes its records as JSON. Decoding the records and checking a known accepted ID first exposed that mistake.

## 5. What changes after an answer?

The next nine comments exposed two defects and several holes in what we tested. The complete comparison before this round was [82 tests at 016741c](https://github.com/kamp-us/kalfa-lab/tree/016741c59711f072ff36e90fb1ea657cc995fea5/lab/names). We kept the existing sequences: reopening, sending or even preparing another request can hide the problem.

**Two defects.** [Prepare accepted an empty ID](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8242965191) under a valid host call ID. We saw the call in the flow journal. The normal caller used the same ID in both places, so the host had rejected it first. The [declaration](Flow.ts) now rejects it too. An empty note body is still legal. Separately, [removing just one address](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8245621280) from an otherwise passing recording gave `fail` instead of `inconclusive`. The [law](Save.laws.ts) now requires the address and corresponding journal for every slot. A present but changed address still fails. [A plan naming an unknown notebook](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8244787386) already returned `inconclusive`. The [recording test](recording.test.mjs) now proves it.

**Two histories for one ID.** A [newly rejected ID](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8242117260) can be corrected before close. An [already accepted ID](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8245283807) stays reserved despite a later rejection. The real host did both correctly. In [the new journal tests](bind-history.test.mjs), changing the original C request to D gives `RequestConflict`. Correcting a different rejected ID to D works. Replaying the original answer must not restore C. Both names keep exactly the two accepted calls across reopen.

**Four ways a caller could lie.** The [send comparison](send-variants.mjs) now reaches [the branch that returns `unbound`](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8244336061). The variants call the real Notes or Flow operations. They never edit the journal observations. `sh packages/program/run --names` runs them on the [new builder](routing-builder.test.mjs) and [blind](routing-blind.test.mjs) suites separately from the original eight controls.

| Planted behavior | Original 82 checks | New suites |
| --- | --- | --- |
| [Release a missed request only before reopen](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8243473754) | missed | both caught |
| [Send a personal miss to the project](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8243878620) | missed | both caught |
| [Restore the old binding after a held delivery](https://github.com/kamp-us/kalfa-lab/pull/64#issuecomment-8242439032) | missed | both caught |
| Reuse a recipient from another name in the same flow | two failures | both caught |

Original checks here means the old tests with the extra hooks installed. The old comparison couldn't reach the rejected send at all. Both new suites accepted the original, a copy and a JSON round trip. A narrower scratch fault remembered only personal misses prepared *before* the project had a destination. The blind checks and the [Noor and Scout example](recipients.test.mjs) caught it. The builder's routing checks missed it.

The authors worked separately with up to 110 nonblank lines and 12 runs for routing, 80 lines and six host opens for [builder](boundaries-builder.test.mjs) and [blind](boundaries-blind.test.mjs) boundary checks, 20 seconds per file and version. We renamed one colliding variant before scoring. In separate disposable host copies, keeping rejected IDs until close or accepting a conflict after a rejection passed all 82 originals. Both follow-ups caught the latter. The blind suite caught the former; the builder let a typed rejection escape. No credit for that error. After [the first comparison](https://github.com/kamp-us/kalfa-lab/commit/2f1bd09386d29cf1c89378756d425c28a44a76c4) the builder explicitly checked the outcome and caught both. A host that copied the request identity passed. The host edits aren't part of the shipped comparison.

**What the follow-up still missed.** A reviewer left Ada’s original personal flow unbound, changed to a second one that had a notebook, then tried to release the original request. A faulty caller silently sent it to the new notebook and said `unbound`. All 114 tests passed. A broader version of this mistake had failed in the blind suite when the first flow later got a binding. That distinction matters. The [four new cases](representative.test.mjs) leave the original name unbound throughout. Both names and both directions of the switch now catch the leak immediately. The `unbound-new-representative` row shows `pass pass caught`: the two earlier suites missed it, and the new test caught it. The real caller didn't leak.

**Next check:** When checking a lost reply, issue a fresh request immediately after looking up the old one. Verify both what happened during lookup and where the next request goes. A correct reply can hide a wrong change to future work.

## Could someone predict the route?

Two fresh readers got the first 18 lines of the [initial guide](https://github.com/kamp-us/kalfa-lab/blob/d86e094871ecc772d9c0e82a82cd7cef8fdb7588/lab/names/README.md#L1-L18) and the declaration, not the implementation. One saw Scout and Ada, the other Noor and Ada. Prepare 1 before the project has a notebook, 2 on C, change to D and reopen. Ada prepares 3 in the project and 4 privately on A. Try 3, 1, 4, 2. Both predicted A gets 4, C gets 2, D gets 3 and no one gets 1. Local execution confirmed it. Both declined to infer permissions or exact replies. The guide explains the rule. Two agent readings do not establish human usability, unaided discovery or quality of diagnostics.
