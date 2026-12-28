# Can two initializers share one checked read, even on replay?

## Before the run

[Chief 2's earlier tests](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-attack/attack.test.ts#L164-L201) caught a wrapper running a handler twice and a wrapper converting a declared failure to a saved success. [Another test](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/test/guards.test.ts#L46-L72) distinguished a denied message from a new one after unlock. I read those original tests, not reruns. Here we retry unfinished creation, not a completed refusal. Check how many times the wrapper invokes the Tool and whether the right caller gets the original typed failure before choosing a fallback.

[The original reader](../../packages/program/test/Reader.ts) checks once per execution of a shared Effect, but doesn't save individual reads. [The preference experiment](../remember-preview/README.md) saved the answers but put the check in page code. Its first checker missed a saved value returning before refusal. Move the order into one ordinary reader. Do not give it a callback that can run an initializer. Only the reader module should know the raw Tool.

Use two independently registered initializers in fixed order, preview then final, sharing exactly one Effect. Stop after position one, then after position two. Delete the file. Deny either position when both answers exist. Allow both and reopen. Repeat with the typed missing theme at each position, and once with equal successful results. I expect two file calls per journal. Every reached job asks for permission. On denial no result should cross from the raw Tool to the denied job, even if tea has looked it up. Check actual attempts, raw returns and failures, the class at the caller, both stages, complete journal and client output. Verify this before the next process starts.

Try duplicating a read, swallowing the failure, checking only inside execution, and returning an equivalent copy. This is an author-side library using the temporary packed host, not enforcement against arbitrary code. No Program or npm change.
