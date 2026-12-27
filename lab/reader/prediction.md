# Two callers of the same reader

[PR 17](https://github.com/kamp-us/kalfa-lab/pull/17) showed a check can run too late even when the caller receives the expected error. The reviewer caught a refusal where we never checked storage. Apply both lessons to a different case: two registered jobs ask the same reader for the same path. Allow the first, change the decision before the second. The author supplies the rule. The reader must consult it per call; Program must discard both jobs’ staged state if the second fails.

Expect two decisions but only one physical read. Check the first refusal too, with a missing file: one decision and zero physical reads. At each failure inspect all Notes log entries before retry. Reopen with both reads allowed and changed contents. Verify the two results independently before another operation. Reusing the first grant should fail, while returning copies should work. This is a test for an ordinary Tool, not a permissions package or permission to journal raw file contents.

## Where tea comes in

Use the existing packed Program and tea file journal. One library stages the title, a second job stages the note lines. Supply the same Effect to both, then change the test file after the first read so a reused result cannot pass by coincidence. The two versions are test markers, not a suggestion that a real importer should mix snapshots.

Kill the child after it stages the title but before the second check. I expect only the original pending creation to survive. On restart, withdraw the first grant and remove the file. Neither caller may get the old title. Then let both run on new text and exit after tea appends the whole answer but before acknowledging it. With both reads now denied, a new host should finish applying that answer, not import again. Check the command identity, exact cells, application and confirmation before either output, and both outputs separately. The last reopen must do no work. A call repeated before a saved answer is **not** an exactly-once read. No new journal format or general Tool API.
