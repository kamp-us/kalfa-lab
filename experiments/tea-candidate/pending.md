# What if the history grows while a command is still unfinished?

## Before the run

[PR 21](https://github.com/kamp-us/kalfa-lab/pull/21) measured history **before** this command. The reviewer caught a repeat: I had checked the last few checkpoints instead of all of them. I also printed cost without asserting it. This time inspect each message, its application and its checkpoint, including when the order changes. Challenge that check with a missing middle checkpoint, an incorrect position and a harmless copy.

Keep the same pinned build from [tea PR 1179](https://github.com/kamp-us/tea/pull/1179) and the same handler. After the command saves `milk` and exits, append unrelated updates using tea's logged store with the worker stopped. [Tea's own restart test](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/effect/logged-resume.test.ts#L189-L207) uses this way of queuing a message. No competing writers. Restart, let tea apply the queue, recover `milk`, save `bread` and exit. Restart again with no updates left to process. Recover both, look for the absent part, try a conflicting save, finish and reopen.

I expect the same answers, one confirmation and no new work on the last reopen. For the same 0, 32 and 512 updates, I expect more journal entries to reach the host **on the second restart** when the earlier answer is behind more checkpoints. The first restart also has to apply the queue, so its cost alone would not show that. Separate reads before the handler from reads inside it. An unexpected count is a measurement, not automatically a tea defect. The promise from Can is about recovering answers, not a fixed cost.
