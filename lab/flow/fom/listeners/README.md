# Which flow heard this Save?

```fab
on @mine#saved -> @can:notify
```

Ada connects Notes to a feedback inbox. Scout repeats the line in the same flow. A separate flow listens to the same notebook and sends to the same inbox. After a restart, how many times should the inbox receive note 9?

**Twice.** The repeat in the shared flow keeps the original connection. The independent flow makes its own call. Recovering the missing answer makes no new call.

Run `sh packages/program/run --listeners` from the repo root. It packs the local packages, runs [both connection suites](builder.test.mjs), [the disk cases](disk.test.mjs) and a comparison against changed implementations. `sh check` includes the tests but not the comparison. The [fixture](room.mjs) checks the tokens of [this one file](notify.fab) with packed fabsh and supplies a single call to the real [interpreter](../fom.ts). The general compiler still does not accept this line. Notes is real. Inbox is a local Program that records `received`, not a person reading a notification or a general delivery service.

## The awkward case

| Action | Shared flow | Independent flow |
| --- | --- | --- |
| Connect the first flow, save 7, archive it, save the same words as 8. Don't run the listeners yet. | Waiting to catch up | Not started |
| Start the second flow, repeat the first connection, save 9. Exit after the first flow's recipient commits 9 but before the caller saves completion. | Sent 7, 8, 9 | Starts after 8 |
| Repeat the shared line while 9 is pending. Run the other flow first. | Still missing the answer | Sent 9 under a different request ID |
| Restart twice. | Checks its original 9 once | No new sends |
| Stop the first flow. Save 10. | No send | Sent 10 |
| Establish a fresh connection in the first slot, save 11 and reopen. | Sent 11 only | Sent 11 |

Repeat with two people instead of a person and an agent, reversing who connects first. The labels don't implement authentication. Each row is checked against sender attempts, lookups, handler entries and the actual Inbox journal. A separate test has the transport explicitly decline one attempt, lets the other flow succeed, then loses the reply to the authorized retry. Only the retry reuses the first request ID.

## What failed

With separate progress files but the previous interpreter, both disk cases failed: four sends, only three distinct IDs. The same source position and call site can occur in different flows. Now a fresh invocation gets an opaque ID saved in its request before send. Recovery uses the saved request. UUID spelling isn't a language rule. The [connection fixture](listeners.mjs) owns the start boundary and chooses eligible events. Separate checkpoints per subscription and event remember progress, not a shared offset at Notes.

- Initial [builder](builder.test.mjs) and [blind](blind.test.mjs) suites each caught all five [connection faults](variants.mjs) and accepted a second implementation. Review found that alternative retained references. Both also accepted a later detached copy. These suites check the connection functions, not disk recovery.
- A reviewer spotted the missing retry case. Changing just the retry ID passed the first two disk tests. Three existing interpreter tests caught that fault. The added disk test rejected it too.
- The ID change exposed two stale test assumptions. The inspection comparison now checks the exact issued IDs within each run and distinct IDs across runs. The mapped-call crash test now rejects another send explicitly instead of crashing a second time on the late-write fault. That first crash earned no detection credit.

[Original question and precedents](prediction.md). Keep the separate start boundary and saved request. Don't infer permission to resend from silence. This is a sequential test driver with one writer, complete local journals and a fixed notebook and recipient. An explicit catch-up command stands in for waking a listener. `present` returns the original author. The field conflict uses a separate one-field fixture where `text` and `title` are both valid; it checks the retained mapping, not a shell error message. No installed prompt, field mapping parser, concurrent connections, history expiry, host death while busy, retry of a removed registration, or power-loss guarantee. The interruption [before sending](https://github.com/kamp-us/kalfa-lab/issues/56) is still open.
