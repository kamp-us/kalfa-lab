# Did the new provider reopen my notebook?

```fabsh
desk with { book: @mine } as one
@one scan --path cart.ts --change c1
```

Keep `one` running. Replace `mine` between completed scans. The person at the desk wants the same notebook, not just the same answer today. This is a test of what we can tell, not a rule that every provider must keep its data.

## Before testing

[Chief 2's replacement](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/replace/test/replace.test.ts#L298-L339) forgot a Save and brought back an archived note. [Lost Archive](../../lab/whole/lost.test.ts) distinguished another notebook with the same request, input and edit number. [Two desks](README.md) needed a test recorder to catch a wrong read of identical rows. Read those tests first. The script comparison did not change providers. None of these results establishes what a copy of the entire journal can answer.

Give each replacement the same three scans. Start two separate books with identical saves and Archive `007`. Lose the first caller's reply after storage accepts it. Let the replacement reopen the original, reopen it after a directory move, open the independently created book or open a full copy made while closed. Check every recipient and report. Before changing the original again, compare these observations separately:

1. The script's provider, the returned active rows and the report. Expect no difference that identifies the notebook. A changed process ID alone should reject even the valid reopen if used as a notebook test.
2. A host with the original caller's uncertainty can use `recover`, without sending Archive again. Expect the independent book to return the original uncertainty, not its own answer. Predict that a full copy can replay the original answer too. Don't treat a missing answer in general as proof of the wrong notebook.
3. Archive the other note in the original only. Scan through the same job again. Expect only the two valid reopens to reflect that change. Repeat the lookup. If the full copy still answers but misses the later edit, successful recovery is not proof of continuing to share one book.

Use the same budgets for all versions and both note choices. An independent challenge should look for a way these observations can disagree. No private notebook field, fabricated recovery token or test path counts as evidence available to Brief.
