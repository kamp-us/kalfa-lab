# Can I run the same desk tomorrow with nobody there?

```fabsh
desk with { book: @mine } as one
desk with { book: @mine } as two
```

The [caller example](README.md) with the **same** notebook on both lines. The author wants a fresh check on each read for `one` and a question for `two`. These are proposed behaviors, not new syntax. In the test, scripts are plain instructions passed to a fresh local Node process. No shell, scheduler, terminal or live service.

## Before testing

[Chief 2's original trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/replace/test/files.test.ts#L109-L157) replayed caller lines and distinguished accepted syntax from a proposed output read. Read, not rerun. [The last Lab test](choice.md) exposed the danger of remembering a person's answer by job or notebook. Keep two launches, remove the room, and compare repeating an instruction with reusing yesterday's answer. The author must be able to tell a skipped job from an empty report.

Prediction: a one-time yes should let a job run today, but not on the next unattended run. A written choice to check fresh reads can still work tomorrow without saving a yes. A new `8.25` on an unrelated row must fail a checked read. A known mismatch must stop before setup even with the instruction. Neither choice grants permission or guarantees the same notebook.

Vary the job, instruction, order, availability of an answer and current offer separately. Hold both names fixed while reversing order, moving or removing the instruction, and changing what `@mine` supplies. Compare explicit no with nobody there. A policy attached to a line number could pass every same-order replay. A remembered verdict could let a changed declaration through. Try both faults and a valid alternative. Observe questions, setups, producer reads, deliveries, replies and reports per job before moving on. Keep the budgets equal. Ask an independent reviewer to challenge the comparison.
