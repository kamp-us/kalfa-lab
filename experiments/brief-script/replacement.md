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

## A full copy remembers yesterday

[The first plan](https://github.com/kamp-us/kalfa-lab/blob/119b17382b7a62e631882a955fbb4fed6ae9190f/experiments/brief-script/replacement.md) had four versions. An independent reviewer added a fifth. A helper can accidentally reopen the old notebook for recovery even when the new provider reads another one. It looks just like a full copy if we only compare reports and recovery results.

In the first five cases, the caller archived note 7. Every version reported `[8]` on the first scan and `[8]` again after replacement. Then another editor archived 8 **in the original**.

| What the new provider opened | Old caller's lookup before and after the edit | Third report | Read and lookup visited the same directory? |
| --- | --- | --- | --- |
| Original | edit 41 | `[]` | yes |
| Original moved to a new path | edit 41 | `[]` | yes |
| Independent book with matching requests | original `OutcomeUnknown` | `[8]` | yes |
| Complete copy, including the saved answer | edit 41 | `[8]` | yes |
| Independent book, recovery helper still on the original | edit 41 | `[8]` | **no** |

Repeat with note 8 archived first. The [original example](../../lab/whole/lost.ts) first archives and restores 7 in that case. Now the matching row is 7 and the old edit is 42. The same two reopens saw the later change. In all ten histories the launch kept the original provider, the next two calls went to its successor and the same Brief child issued all three. A different provider ID didn't imply a different notebook.

## Who can tell?

- [Brief](brief.fab.ts) receives only active rows. At the second scan it had no way to tell these histories apart from those rows. At the third scan an editor who knew about the later Archive could spot the stale report. Brief alone doesn't know what the editor did.
- The [Lab host](../../packages/program/src/lab.ts) has `recover`. Setup checks that the second book answers its own caller with the same edit. On every scan the test uses the first caller's real `OutcomeUnknown`, not a new request or the second book's receipt. The [helper](reopen.ts) checks that the lookup didn't append anything. No Archive handler ran during a scan. Success is evidence about one old request. A closed journal copy can answer it too. That is not a failure of recovery.
- The [test](brief-replacement.test.ts) records entry to the Notes output and the host used for lookup. It compares filesystem device and directory numbers in its own temporary workspace. That catches the split helper. These are test observations, not notebook IDs for use in a language. This experiment assumes ordinary directories, no links or concurrent moves and one writer. Copying a closed journal is a deliberate control, not a supported migration procedure.

## Replay

Run `sh experiments/brief-script/run` from the root. See the [prompt fixture and prerequisites](README.md#what-ran). The original twenty cases and the ten replacement cases run together. This reuses the lost-reply child, not Chief 2's historical runner. It changes no product code or Program API. Only completed calls are followed by replacement. No automatic failover during a call, login or installed Watch is under test.

## What changes after this review?

Roadmap: Phase 2, step 2 of 9. The author files didn't change. The test adapter supplies the rows and runs a separate recovery check. No production provider implements that check here.

Keep the moved original and the full copy. Check which host supplied the evidence before trusting an old answer. Don't infer continuing access to the same data from process identity, a path, identical rows or one recovered answer. Next, take the question back to the author: what can a script verify about a declared reader without knowing the provider's private storage?
