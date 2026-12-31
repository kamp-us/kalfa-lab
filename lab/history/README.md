# Did request `007` get the right answer?

[What if a blank Save was refused between the two successful calls?](mixed.md) The new `outcomes` read keeps all three calls and can also show an issued call with no answer. The original `current` read below still requires complete successes.

Yes in this run. An ordinary [History Program](history.ts) reconstructed two successful calls after Notes exited. It needed a read supplied by the host. It didn't need the Notes code, a Notes client or the rules about what a Save should do.

Run `sh packages/program/run` from the root with Node 26 and pnpm 12. Look for `inspect two old Saves`. The test uses a disposable consumer of the packed package. [Prediction and closest prior test](prediction.md).

## What the caller saw

[Save](save.ts) writes each caller's receipt to a different file from the notebook journal. Exit without closing Notes **after** receiving the first reply. Reopen in another OS process, make the second call and retry the first ID. Neither process is running during inspection.

| Request | Input | Caller saw | Journal reply | Recorded `saved` |
|---|---|---|---|---|
| `007` | milk | note 7 | note 7 | note 7 |
| `7` | milk | note 8 | note 8 | note 8 |

The retry returned note 7 without changing the journal. A separate counter saw two handler entries in the two instrumented processes. Inspecting the history left the journal and counter unchanged. Two saved replies alone cannot tell us how many times the handler ran.

## What the inspector can read

The [host adapter](facts.mjs) reads one complete file journal. It exposes the notebook ID and four kinds of facts. The inspector has to join them:

1. The call has a request ID and a message ID.
2. The record that issued the work names that message and a delivery number.
3. The answer names the delivery number. It has its own message ID, reply and events.
4. The application record names the answer's message ID.

The inspector checks that the request data agrees along the way. It returns the recorded answer even if the Program got it wrong. No private state, writes, initializer data or caller receipts are supplied to the inspector. Inputs and replies **are** visible. This is a trusted local fixture, not an access policy. The adapter depends on today's journal layout, including how answer IDs are encoded. It only handles well-formed storage for this successful-call trial. It isn't a public read API or a way to audit arbitrary files.

If the selected notebook doesn't match or a link is missing, the inspector reports `unknown`. If an entire group of four rows vanishes, the remaining history can look complete. With only the second group, the first caller's check is inconclusive and the second passes. Without an independent list of requests, the inspector can't tell a whole group is missing.

## What the author can check

[The Save law](Save.laws.ts) combines three checks:

```ts
export const saved = onSave(matchesRequest, matchesReceipt, announcedOnce)
```

Check the operation and input against what the caller requested, the reply against what the caller received, and the single `saved` event against the reply. The live check copies the handler's input at entry, then observes its return and emissions. The host doesn't expose the ID to the handler; we pair by running one fresh Save per process. The later check sees recorded replies and events. Neither establishes delivery to a listener. The [earlier refusal law](../whole/laws.md) also needed before and after values of `active`. This read does not supply them.

[The test](history.test.mjs) changes copies of the saved answers, not Notes. Sorting reply IDs gives `[7, 8]` every time. The request check passes throughout this table. Both requests get the following verdicts for the other two checks:

| Change | Receipt only | Event only | Both |
|---|---|---|---|
| None | pass | pass | pass |
| Swap replies | fail | fail | fail |
| Swap events | pass | fail | fail |
| Swap replies and events together | fail | pass | fail |

The last row matters: the journal agrees with itself while contradicting the caller. If both sources lie together we can't detect it. The checks also don't say the original Save algorithm was right just because the caller, reply and event agree.

## What escaped

A builder and an independent verifier started separately with the same example, facts and report contract. The verifier saw no implementation. We froze both submissions, asked what else could vary and froze the [expanded tests](independent.test.mjs) before sharing results. This independence covers reconstruction, not the coordinator's host adapter, restart fixture or law.

Both suites accepted the submitted inspector and a version that copies the assembled calls. The initial nine tests caught 9 of 13 deliberately broken copies. They caught ignored targets, numeric request IDs, skipped row counts, unchecked application links, skipped uniqueness checks, always returning the last reply, keeping only the first event, comparing JSON key order and requiring increasing deliveries. Six added tests caught three more: truncating at two calls, remembering the first target and copying the first operation name to every call.

Both missed reusing the previous event list when the next one was empty. The coordinator kept the two real Saves and emptied each event list in turn. That also caught borrowing the next call's events. Duplicate events failed too. Removing either law helper or always applying both failed the comparison above. These are local fault counts, not general coverage estimates.

A reviewer found four more shortcuts that passed the original integration test. All four failed after we reversed only the receipts, changed only the requested notebook on the first read and changed text without changing IDs in the reply and then the event. The shortcuts paired by position, trusted the first notebook read, compared only note IDs with receipts or compared only IDs with events.

Two [review](https://github.com/kamp-us/kalfa-lab/pull/51#issuecomment-8173395009) [comments](https://github.com/kamp-us/kalfa-lab/pull/51#issuecomment-8173441988) exposed mistakes in the checks themselves. A complete `restored` event instead of `saved` came back inconclusive. An object edited after emission made the live observer accept an event with the wrong text. Both [regressions](evidence.test.mjs) failed before the fixes. The law now checks the event name and data after reading the evidence. The observer copies data at emission.

Three further comments exposed the same problem elsewhere. A [null reply](https://github.com/kamp-us/kalfa-lab/pull/51#issuecomment-8173618188) or [different input](https://github.com/kamp-us/kalfa-lab/pull/51#issuecomment-8173669942) came back inconclusive. Both now fail for the selected request. Missing data or a different ID stays inconclusive. The [live check](https://github.com/kamp-us/kalfa-lab/pull/51#issuecomment-8173703070) also passed when we deliberately sent `rice` to the handler for a `milk` request: it took both inputs from the receipt. We kept that substitution as a separate test, and varied the input again by editing it inside a handler.

[Another review](https://github.com/kamp-us/kalfa-lab/pull/51#issuecomment-8173916972) found that comparing only declared fields hid an extra field in the recorded input. We reproduced the same miss in replies and event data. These checks now compare whole JSON values, independent of object key order. When the reply and event both gain the same field, they still agree with each other, but the caller's receipt exposes the change. This is an evidence comparison, not a general rule for schema compatibility.

We kept the request links and separate caller evidence, dropped sorted results as proof, and would next test what an outside tool can establish when a receipt is unavailable. No general history interface, flow execution, editor or runtime change follows from this trial.
