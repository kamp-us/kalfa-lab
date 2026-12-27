# Which notebook got the edit?

Saving `milk` after a retry put it in the wrong notebook even though the caller saw the right notes and the host imported exactly twice. That was the [deliberately broken `latest` host](routes.ts), not a Program bug.

Run `sh lab/run create` from the root with Node 26 and pnpm 12. It uses the packed package, the [existing import and policy](../../packages/program/test/Import.ts) and real tea file journals. No network service or model call. See [prediction](prediction.md) and [first comparison](https://github.com/kamp-us/kalfa-lab/commit/aa3db0914619ca17412466eecd25da9975d84474).

## What changed since the earlier retry experiment?

The caller used to keep its request in memory while only the host restarted. Here both run in the same short-lived process, with a new process for each exchange. The parent tells the [caller](request.ts) which submission to use, never its ID, journal or answer.

```ts
const request = step === "retry-a" ? retry(file) : begin(file)
```

`begin` creates a new file exclusively and writes a random request ID before sending. `retry` reads that ID. Missing or malformed files fail locally. The receiver uses the ID as a directory name for this one fixed import. Its existing `open` call creates a notebook on the first delivery and reopens it later. The notebook's own ID comes from tea's saved initial state, not the name of the directory. Only the comparison routes consult the delivery history.

1. Create A from `cart` and `login`. Exit with code 17 after the host is ready but before it replies. A's journal contains the completed import. The parent receives no output.
2. Create B from the same files. B shows cart 7 and login 8. Two notebooks exist. Each has read the notes file and policy file once.
3. Retry A. The list again shows cart 7 and login 8. Save `milk` through that client. The answer is note 9 in **every** version. The [test](create.test.ts) finds the actual write in the journals, including the one the caller never heard about.

| How the host chooses a journal | Notebooks after each request | Where milk went |
| --- | --- | --- |
| Request ID, with or without a prefix | 1 → 2 → 2 | A |
| Reuse the numbered directory with that ID | 1 → 2 → 2 | A |
| Return the newest journal for a repeat | 1 → 2 → 2 | B |
| New directory per delivery | 1 → 2 → 3 | A third notebook |
| Start directory numbers at 1 but retry from index 0 | 1 → 2 → 3 | A third notebook |

One independent helper supplied both numbered choices before the first run. All six versions had the same budget: three deliveries and one Save. Rows alone distinguished 0/3 planted mistakes, counts 2/3, the destination of the Save 3/3. All three valid versions passed. These are known examples, not discovery scores. A passing suite means each broken version produced the predicted mistake. A missing expected reply, a wrong exit code or a missing notebook record fails the run.

## What the first check missed

I changed the observation to repeat the confirmation of creation instead of reporting the Save confirmation. All seven tests still passed. Counting confirmations missed which command was confirmed. The test now compares command IDs. In a disposable checkout run `git apply --unidiff-zero lab/create/confirmation.patch` then `sh lab/run create`. All twelve delivery cases should fail on the confirmation check. This changes the observer, not tea.

Other disposable edits hid the Save, reported A as the destination while writing to B, and sent a new request instead of retrying. Each failed. Reversing directory enumeration still passed. These checks concern accidental mistakes, not fabricated journals.

## What about B’s first client?

I tried creating B correctly but handing its caller a client for A. The independent reviewer identified the same gap. All seven original tests passed. The identical list said nothing about where B’s caller could write. Now each route also gets a separate two-delivery run that saves through B’s first client. The edit must land only in B. That catches the substitution in all six versions without making the original retry comparison easier.

I also delayed saving the caller’s request until after opening the notebook. The original tests passed. The caller now checks the file immediately before sending. A first attempt to replant this mistake put the write just **before** sending, which correctly passed. Moving it after the open failed all twelve exchanges that test delivery.

The reviewer found another gap: removing both Save IDs let two missing values compare equal. That passed the old seven tests. The current check requires a nonempty request ID before comparing it with the answer. Removing both now fails all twelve delivery cases. The thirteenth test checks missing, corrupt and already-used caller files.

## Limits and next case

Keep one request per submission and verify the notebook that receives the next edit. Don't choose by input contents or recency. These trusted local files assume intact storage, one writer and a caller that knows which submission to retry. A valid but substituted ID is not detected by UUID validation. Losing the host journal can create another notebook. There is no conflict check for changed arguments, authorization, concurrent request handling, cleanup policy, power-loss proof or new API here.

Next, interrupt **before** the whole import is saved. Change the source after the first read, restart, and check both its contents and the number of actual reads. Completed imports don't establish that a Tool can remember individual results.
