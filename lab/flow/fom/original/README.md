# Which notebook can answer after `@mine` moves?

```fab
@mine:save --text "check src/cart.ts"
```

A saves the note, but the caller misses the reply. Now `@mine` means B. A new Save goes to B. Checking the old Save must still ask A, if A is available and a check is allowed. Otherwise the caller keeps waiting. A check cannot authorize a send. This applies to the person at the prompt, an agent and the [draft script](draft.fab).

## Prediction before the permanent check

The [previous interpreter](https://github.com/kamp-us/kalfa-lab/blob/ffe09d716fd52013e7703e02abfb92ca4f7c4176/lab/flow/fom/fom.ts#L27-L37) waits when the name moves, even if a host could check A directly. The [earlier disk test](../../../history/notebooks.test.mjs) showed why a matching request ID, input or reply cannot identify a notebook. [Chief 2's caller](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/x/answers/answers.test.ts#L24-L54) checked for a stored answer and could start new work when none appeared. We read that trial, did not rerun it, and do not borrow its resend policy.

A temporary script recovered a lost success and a lost refusal. The direct caller still needs a permanent check that it can find its own unfinished submissions after a restart without being given the original command or a request ID. We expect a history keyed by command text to confuse two Saves, and a queue that stops at the first unavailable recipient to strand a later answer. An independent JSON copy should work.

Watch the attempted checks, actual handler entries, both Notes journals and the editor's received operations. Check immediately while A is offline, after access returns and on a second reopen. Keep a caller's work separate from another person's or agent's work. No shared permission is implied.

For the direct caller, give a builder and a verifier who cannot see the implementation the same contract. Allow each 80 nonblank lines of tests and 50 submissions or checks. Freeze them before comparing with a separate author's valid and broken alternatives. The earlier interpreter trial used 85 lines and 48 runner calls per suite. Count assertion failures only, never crashes or incomplete tests.
