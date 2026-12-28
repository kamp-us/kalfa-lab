# What did an interrupted Undo do?

## Before the run

[Last time](lifetime.md) a closed client interrupted without running Undo. This time A is live when the editor clicks. After a switch to B, only A may receive that click. The caller should not treat a stopped wait as proof that nothing happened.

I read [Chief 2's original Jobs test](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/test/programs.test.ts#L178-L196), not a rerun. Undo removed a job while the fetch was held, but the fetch ran again on restart with the same request ID. [The existing Save test](../../packages/program/test/consumer.test.ts#L106-L137) interrupts the waiter, not the host. Here the pending work is Undo itself. Start closing the host during storage. No outside fetch or network.

Pause the request or its answer. Either withhold the write and report an error, or let it land and hold the acknowledgement. Observe the actual append, start closing the session while the response is blocked, then release it. Wait for the storage callback and close to finish before reopening. Count client requests, handler entries, journal records and restored notes independently. Check B before and after. Distinguish success, typed error, interruption, defect and timeout. Compare with an uninterrupted click.

Prediction: losing the request before it lands leaves A unchanged. A saved request can restore the note on reopen even with no saved answer. Losing the answer before saving can run the handler twice but should commit one restoration. A saved answer should not run the handler again. I suspect the same interruption can accompany different outcomes. If shutdown drains the write instead, record that. Try a wrong destination, a false interruption and an equivalent action. The observer can inspect request IDs in storage. That does not mean the current editor has an ID to recover a click.
