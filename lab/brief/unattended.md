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

## Second prediction: the caller who only checks exit status

The [first runner](https://github.com/kamp-us/kalfa-lab/blob/3ada1f45f5765256975ca159d4b903b3cb39d4eb/lab/brief/unattended.ts) exposed the difference in a trace, but exited successfully even when neither job ran. A caller checking only the exit status would miss unfinished work. Try a nonzero status for any incomplete job and one outcome per job. Reversing the order must not turn a skipped job into overall success when the last job succeeds. Conversely, an empty successful report must not signal failure. This is a test convention, not a shell decision.
