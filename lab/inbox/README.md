# The correction arrives while the first note is still running

Run `sh packages/program/run --inbox`. This compares [a bare host](baseline.mjs) with [a receiver-side inbox](receiver.mjs) around the same packed host. Both use local Feedback Programs. The bare example uses integers and a Save; the inbox example uses `notify` and nested feedback. No shell, network or production adapter is involved.

| What was on disk after the abrupt exit? | After recovery with no new sender input |
| --- | --- |
| Bare: 7 entered its handler. The host read 8's input but only 7 reached the journal. | Handler 7 entered again. Only 7 committed. The host never acknowledged accepting 8. |
| With the fixture: 7 entered. Both 7 and 8 have receiver-side acceptance records. The processing journal has only 7, unanswered. | Handler 7 entered again, then 8 entered. One committed answer and event for each, in that order. |

The test driver pipes two requests to the initial process. Only after 7 enters the handler does the fixture accept the correction. The driver checks the receipts and reopens the inbox after process exit, before restarting the Program. Later processes get no sender input. Another notebook running the same Program takes neither request. Two more restarts leave the answers and counts alone.

A second cut exits after 7's answer but before marking the inbox entry finished. This causes one extra dispatch of the original 7, not another handler entry. The [test](restart.test.mjs) compares all dispatches with handler entries, linked journal answers, emitted events, pending requests and current state. Two independent connection-free inbox suites each caught five faults and accepted copied records. Those comparisons cover the inbox functions, not the whole receiver.

## Can a bad note strand the correction?

[Can found that it could](https://github.com/kamp-us/kalfa-lab/pull/70#issuecomment-8274960790). Send note 7, then `{note: {number: 8}}`, then correction 9. The original receiver acknowledged all three. On the first restart it saved 7, then stopped at 8 because `text` was missing. On the second restart it stopped at 8 again. It never tried 9.

The receiver now checks the declared `notify` input before accepting a new request, including the first one. The sender gets `invalid` for 8. Only 7 and 9 are on disk. Both finish on restart. A corrected request can also reuse a refused ID. The generic inbox still knows nothing about note schemas. This does not repair previously accepted bad data.

[Admission tests](admission.test.mjs) check the receipts, file, actual dispatches and saved state. The [second suite](admission-blind.test.mjs) initially used the slot name instead of the notebook ID and failed before sending. It now uses the ID returned at startup. Both suites originally missed a version that accepted undeclared fields. Keep the nested and outer extra-field cases: the packed client rejects both. See [tea’s rule on checking the stored payload](https://github.com/kamp-us/tea/blob/ea67da9d7d138b0e0c9595ebdbdd94233ad2d6b5/.decisions/0038-engine-owned-durable-log.md#L73-L75).

**Bounds:** one receiver writer; two sender labels with already unique request IDs. Rewrites a trusted local file and retains completed requests. No concurrent admission, admission permission, compaction, sender retry protocol or power-loss guarantee. The work in 7's handler ran twice; don't use the number of saved answers as evidence that an external effect ran once. This experiment doesn't select a storage design.
