# Can Brief change notebooks without changing its code?

```fabsh
desk with { book: @mine } as one
desk with { book: @other } as two
```

Those two lines are the caller experience under study. **This replay runs the packed TypeScript API, not fabsh.** [Brief](Brief.ts) takes a reader of `{ id, text }` rows. It imports neither provider. The [test](reader.test.ts) supplies the reader instead of a script. Nothing in Brief's four maps tells fabsh that the reader is required.

Both notebooks have the same three notes. Two mention `src/cart.ts`. Brief should report IDs 7 and 9 for either notebook. Archive 7 in just one. The next scan of that book should report 9. The other should still report 7 and 9. Neither scan should read the other notebook, even when the reports would be identical.

## Before the independent challenge

[The plan before the independent challenge](https://github.com/kamp-us/kalfa-lab/blob/c45a3b3c3c4b9efd357def25c736d2f536c81019/lab/brief/README.md) followed a local experiment, not a blind prediction. Two things already worked separately: a typed reader in the Lab and a role supplied by a script in the product test host. The latter needed an adapter. The initial checks caught a swapped reader and stale rows. They accepted a copy. A first comparison of entire reports was wrong: the two prompts named different jobs. Check each origin rather than demanding identical envelopes.

The [earlier replacement test](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/replace/test/replace.test.ts#L298-L339) showed that copying visible notes doesn't copy a notebook's request history. [The editor test](../whole/switch.test.ts) checked which notebook received a delayed edit. Both tests were read for this comparison. Here even a correct, read-only report can hide an extra visit to the wrong book.

Compare checking each report alone with checking the reader and report together. Ask an independent reviewer for a mistake and a harmless change. Give each the same two books and scans as the original. Expect the second check to catch at least one mistake the reports miss and to accept the harmless change. Keep the first result if that fails. This tests source selection, not what happens to an outstanding call during replacement.

## What slipped through

An independent reviewer proposed three [reader changes](controls.ts). The [first check](https://github.com/kamp-us/kalfa-lab/blob/0f142df0ed9ba4a37cbe93ce311d6e21ad9887a2/lab/brief/reader.test.ts) missed a cache shared by two books. It read the correct book every time but reused the first list it saw of each length. After the first archive, only one book had two notes. So every answer still looked right.

Then we archived 9 in the other book. Now both lists contained two notes, but the matching ID was 9 in one and 7 in the other. The cache returned 9 twice. The handler visits were still exactly right.

| Reader | Replies and events alone, first case | Add handler visits | Add the second archive, check both |
| --- | --- | --- | --- |
| Read the other book too | missed | caught on first scan | caught on first scan |
| Share results by list length | missed | missed | caught on `two/c3` |
| Copy each row | accepted | accepted | accepted |
| Original reader | accepted | accepted | accepted |

Both assignments gave the same result. Each variant gets five requests across the two jobs, then two more in the extension. The repeat of `c1` after Archive returns the earlier report without another read or event. The test checks both Brief journals after each request. It counts entries to `active`, not disk reads or arbitrary TypeScript work. The examples use literal substring matching, not a path parser.

The same Brief also worked with a map instead of a Notes client. A reader that refused access returned a typed failure, including on repeat. Only a new request could report an empty list after access returned. This simulates a refusal, not an operating system permission check.

## Replay

Run `sh packages/program/run` from the repository root with Node 26 and pnpm 12. The ten reader cases, twelve [reopen cases](replacement.md), eight [reader discovery cases](discovery.md), seven [output comparisons](fit.md), twenty [launch versus read cases](policy.md), seven [stricter ID cases](positive.md), eight [script author choices](choice.md) and three [unattended rerun tests](unattended.md) run after the whole Notes tests. `sh check` includes them. A green control means the test reproduced the stated detection or miss. Neither command runs a room or installs a script.

## What changes after this review?

The previous editor test taught us to check the recipient. That caught an extra read but missed a wrong answer from the right reader. Keep the two opposite archives and the valid copy. Drop list length as a reason to reuse results. Next, check whether the script runner can show which provider it reached when two providers return identical reports. No new Program field or binding syntax is proposed.
