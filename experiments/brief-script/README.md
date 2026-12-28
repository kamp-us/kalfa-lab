# Which notebook did the script reach?

```fabsh
desk with { book: @mine } as one
desk with { book: @other } as two
@one scan --path src/cart.ts --change c1
@two scan --path src/cart.ts --change c1
```

The person who started `one` expects only `mine` to be read. For `two` it's `other`. Both books start with identical rows. Can we tell if the wrong book answered even then?

## Before testing

The [old shell trial](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/v1/w-replace/fabsh.test.ts#L22-L81) parsed a request the target couldn't take. A [replacement trial](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/replace/test/replace.test.ts#L342-L375) confused a book that hadn't been filled with an empty one. Both read, not rerun. In [the packed Lab](../../lab/brief/README.md) the right reader ran but a shared cache returned the wrong rows. A prior local prompt experiment needed a test adapter. It did not run the opposite archives through the shell.

Keep the same script and Brief throughout. Reverse which book each job gets. Scan both, archive 7 in the first book and 9 in the second, then scan both again. With equal lengths the matching IDs must now be 9 and 7. For every scan compare the declared role and launch, the runner's saved send, the provider entered, the actual book read and the applied report. Check the idle job before its next scan can hide a mistake.

Prediction: the saved send and report together will miss a visit to the other book while the rows are identical. Recording where the data was read should catch it. The reader trace alone will still miss the shared cache. A copy of the rows must pass. Compare the same scans in both assignments. Ask an independent reviewer for a different mistake. Keep the first miss, even if it means the observer needs work. No replacement during a call in this comparison.
