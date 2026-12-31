# Which notebook can answer after `@mine` moves?

```fab
@mine:save --text "check src/cart.ts"
```

A saves the note, but the caller misses the reply. Now `@mine` means B. A new Save goes to B. Checking the old Save must still ask A, if A is available and a check is allowed. Otherwise the caller keeps waiting. A check cannot authorize a send. This applies to the person at the prompt, an agent and the [draft script](draft.fab).

## Replay

Run `sh packages/program/run --original` (Node 26, pnpm 12). It packs Program, fabsh and Diagnostics, runs the disk and focused checks, then compares the focused checks against altered versions. `sh check` includes the tests without deliberate faults. `sh packages/program/run --fom` checks the existing interpreter trials separately.

[Notes](../../../../examples/notes/whole/Notes.ts) still declares one `save`. There is no new handler for a lost answer. The Lab [direct caller](submissions.ts) and [interpreter](../fom.ts) share `checkAnswer`. A host that only knows the current name can use `lookup`. A host that can also reach the old address may supply `lookupOriginal`. Both are reads. The existing Overnight host supplies no second route. The interpreter's separate permission to retry after an explicitly unaccepted send has not changed.

### The rule without TypeScript

1. Bind the name once for each new submission. Save its notebook, request ID, operation and input before sending. Two identical submissions still get different IDs.
2. Check only the caller's unfinished requests. Don't run their command text again. A missing answer, an unavailable notebook or a denied check leaves that request unsettled. An answer from the new notebook cannot settle it. Keep checking other requests.
3. A success and a declared refusal are both final. The caller gets the corresponding typed result. Only the draft that submitted that request gets marked. A completed request needs no further check.

### One run

Each action in the [disk test](disk.test.mjs) starts a fresh Node process. The [room](room.mjs) deliberately hides three replies after Notes computes them. The first notebook receives Ada, Scout and draft a: notes 7, 8 and 9. After the name moves, the second receives Ada and draft b: notes 7 and 8. Even the first note number and text match. Draft b finishes before a. When the first notebook becomes reachable again, Scout recovers 8, Ada recovers 7 and draft a gets 9. Five handler entries stay five. With blank text, draft a gets `markInvalid` only after Notes' declared `InvalidNote` is recovered. The tests repeat with Noor instead of Scout.

The observer reads the closed notebooks after each check. It compares attempts, handler entries, Notes records and actual editor operations, including while work is pending. [`agreesWith`](../../../history/outcome.laws.ts) compares a caller's receipt with the notebook report, both directly and after a JSON round trip. A different notebook is inconclusive, not evidence of an incorrect answer. The [same-actor case](disk.test.mjs) deliberately puts an unavailable submission before an answer the caller can recover now.

## Prediction before the permanent check

The [previous interpreter](https://github.com/kamp-us/kalfa-lab/blob/ffe09d716fd52013e7703e02abfb92ca4f7c4176/lab/flow/fom/fom.ts#L27-L37) waits when the name moves, even if a host could check A directly. The [earlier disk test](../../../history/notebooks.test.mjs) showed why a matching request ID, input or reply cannot identify a notebook. [Chief 2's caller](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/x/answers/answers.test.ts#L24-L54) checked for a stored answer and could start new work when none appeared. We read that trial, did not rerun it, and do not borrow its resend policy.

A temporary script recovered a lost success and a lost refusal. The direct caller still needs a permanent check that it can find its own unfinished submissions after a restart without being given the original command or a request ID. We expect a history keyed by command text to confuse two Saves, and a queue that stops at the first unavailable recipient to strand a later answer. An independent JSON copy should work.

Watch the attempted checks, actual handler entries, both Notes journals and the editor's received operations. Check immediately while A is offline, after access returns and on a second reopen. Keep a caller's work separate from another person's or agent's work. No shared permission is implied.

For the direct caller, give a builder and a verifier who cannot see the implementation the same contract. Allow each 80 nonblank lines of tests and 50 submissions or checks. Freeze them before comparing with a separate author's valid and broken alternatives. The earlier interpreter trial used 85 lines and 48 runner calls per suite. Count assertion failures only, never crashes or incomplete tests.

## What failed and what we kept

- Script trial: the builder's six checks passed. The blind test expected completion while its own simulated editor returned unknown. Correcting that acknowledgement let it pass. It still missed a changed request ID that the builder caught. The permanent checks compare complete requests, not just operation and text.
- Direct trial: the builder used 12 tool calls against a limit of 10. It passed five initial tests, but gets no budgeted score. The independent tests passed five of seven. Two incorrectly expected a string target rather than the pair `['mine', 'save']`. The alternative implementation made the same mistake and asked for the actor instead of the alias. After correcting both fixtures the two scratch versions passed all twelve. Three injected faults produced clean assertion failures. Two more runs included exceptions and got no credit.
- The scratch caller swallowed every lookup exception. The final caller treats an unavailable address as an explicit `unknown`, not an arbitrary exception. Replaying the corrected scratch tests on that implementation passed ten of twelve: both old offline fixtures threw instead of returning `unknown`. A thrown check now interrupts the batch and leaves all entries available. [The regression](pending.test.mjs) interrupts the second check after the first has answered. The disk fixture separately exercises unavailable and denied addresses.
- The first [comparison](compare.mjs) crashed copying a relative path; resolving it fixed the harness, not the behavior. The first compact suites then missed stopping at an unanswered entry. Now they check both the later answer and the earlier request on the next pass. A different bad implementation that dropped the pending neighbor also fails. The two permanent suites test different callers. A `pass` on a broken version means that suite missed it. At least one suite must reject each fault, and both must accept a copied request.
- A review of the earlier observer showed that sending an editor request twice under the same ID can leave one journal entry. The disk test also counts editor send attempts. The repeated send now fails even when the editor applies it only once.

### Which name moved?

[Can noticed](https://github.com/kamp-us/kalfa-lab/pull/67#issuecomment-8265100593) the test moved the editor before checking its lost reply. Always checking `mine` instead of the pending call's binding passed all six focused tests. So did a version that made that mistake only for `markSaved`. The [revised checks](script.test.mjs) restart while `mine` has moved but the editor has not. Both lookup paths return `unknown` for `markInvalid`; the test checks which one ran. It then moves the editor and checks the original address. On success, the unchanged editor can settle `markSaved` even with no old-address route.

The first attempt accidentally returned a Notes refusal for an editor lookup in the broken version. That crashed and got no credit. With the two routes returning the same `unknown`, the bad route fails by assertion. The real interpreter and a version that copies the target pass. No runtime change.

## Limits

These are local test drivers, not an installed terminal, real users or an autonomous agent. [The direct fixture](command.mjs) accepts only the example Save shape using packed tokens, not a new general grammar. A supplied draft event represents the editor submission. Its operation handlers and both Notes stores are real. The fixture supplies a trusted directory, a fixed editor, caller labels, access decisions and the lost delivery. No authentication, remote discovery or concurrent writers. The notebook still needs a compatible declaration.

The direct file contains pending work only. It does not archive settled answers or guarantee delivery to a screen after clearing them. It handles clean process exits, not power loss. A stop between saving and sending can leave a request pending indefinitely. No claim of exactly-once handler execution across an interrupted write. The tests use the existing Program package's pinned tea 0.44.0. In a separate checkout, changing only the tea pin and lock to the published 0.45.0 failed at the existing Program host (`src/lab.ts` lines 47, 61, 72) before any caller tests ran. No dependency upgrade here.
