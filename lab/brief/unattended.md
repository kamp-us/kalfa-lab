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

## What happened

The [test](unattended.test.ts) runs the [local runner](unattended.ts) 18 times. Each process gets two instructions and the current notebook declaration. A scripted answer is separate input for that run only. There is no saved answer file or interactive terminal. The names `ask` and `check` only exist in the test. The two jobs run independently and share one provider if either runs.

| Same two jobs | `one` (written check) | `two` (question) | Exit |
| --- | --- | --- | --- |
| Scripted yes for `two` | `[7] → [9]` | `[7] → [9]` | 0 |
| Remove just the answer source | `[7] → [9]` | needs answer | 1 |
| No matches on the later read | `[7] → []` | needs answer | 1 |
| Run `two` first, still unattended | `[7] → []` | needs answer | 1 |
| Both lines now request checks | `[7] → []` | `[7] → []` | 0 |
| `@mine` now allows `8.5` | mismatch | mismatch | 1 |

The last row is about a possible value, not an observed read. Neither job started. With a recognized integer declaration, both ran without asking. With an unrecognized declaration that admits `8.25` but not `8.5`, the provider can still return a bad list. The checked reader refused that list, delivered nothing to [Brief](Brief.ts) and emitted no report for that request. Both written checks and a scripted yes were exercised on that path. An explicit no and a missing answer have different outcomes.

The caller gets an exit status and one outcome per job. The test also checks the ordered record of questions, decisions, setup, visits, deliveries, replies and applied reports after each request. It compares that trace after the child exits. A timeout or missing JSON fails the test. Fixtures reset the rows for each job; this does not test concurrent notebook changes or recovery of a running desk.

## What changes after this review?

An independent reviewer suggested reversing the jobs. If an unanswered question stops the whole run, the instructed job vanishes. We tried that shortcut, assigning the instruction by line position, sharing it by notebook name and letting the instruction override a mismatch. Each failed the [first comparison](https://github.com/kamp-us/kalfa-lab/blob/3ada1f45f5765256975ca159d4b903b3cb39d4eb/lab/brief/unattended.test.ts) in a disposable copy.

A later success clearing an earlier failure gave exit 0 instead of 1. Treating an empty list as failure did the opposite when both jobs completed. Checking only the first list missed the later fraction and failed the test. The opposite mistake, skipping the first list, passed [all fourteen runs](https://github.com/kamp-us/kalfa-lab/blob/0da234958bcebd3e8064d52bf3b0f89705a09c69/lab/brief/unattended.test.ts). The builder added a fifteenth: return the fraction first and repair it. The same shortcut gave exit 0 instead of 1. Keep both orders. The later valid request must succeed without erasing the earlier refusal.

The [next fifteen runs](https://github.com/kamp-us/kalfa-lab/blob/ba1c36f4f54acfe8c74ce9dd469212206fbfe837/lab/brief/unattended.test.ts) still missed four mistakes. The builder found that an explicit no could stop the other job or that one job's refusal could mark the next as failed. Independent review pointed out that answers could follow line position, or all two-row lists could be rejected. All four passed in separate copies. Reverse two asking jobs with opposite answers. Give only `one` the fraction and give `two` a valid integer in the same place. Repeat in reverse. Each shortcut now fails. The valid pair reaches Brief intact and reports only the matching ID.

Run `sh packages/program/run` or `sh check` from the Lab root with Node 26 and pnpm 12. Phase 2, step 2 of 9. Repeat the instruction, not an answer or a verdict. Keep partial completion visible. No syntax, public API, access rule or default adopted. The runner assumes independent jobs. It doesn't decide whether a job depending on a skipped one may run.
