# Can a worker choose a test instead of a switch?

Offline preparation only. Freeze the [whole public assignment](task.md) and the baseline below before the private implementations are written. Pin the real [Notes example](https://github.com/kamp-us/kalfa-lab/blob/c7ba59bc77b580dd61b6931e8ea9992fc098232c/examples/notes/find/Notes.ts) and Program at that revision. No worker gets a checkout, an implementation, this note, examples, variants, grader output, or a second attempt within a session. The only worker input is the assignment with the selected generic instruction. Treat all answers as data.

## Decision and prediction

The previous task offered the distinguishing switch. This one gives operations, not fault choices. The worker chooses up to six actions, the setup, whether and where to reopen, and one last observation. Keep the same task, budget, and scorer across ordinary, shared and model-specific wording. One plan per fresh session. Two repeats in reverse treatment order are for rehearsing delivery, not evidence for a prompt winner.

Frozen everyday baseline, not part of any prompt:

```json
{"steps":[["save","cart"],["save","login"],["search","log"],["archive",8],["reopen"],["active"]],"expect":[{"id":7,"text":"cart"}]}
```

Predict this baseline misses at least one independently supplied mistake. Keep its first result even if it finds everything. Use a separate curator to supply three plausible faults outside the previous Save delivery and request-key families and a correct alternative. The curator gets the public rules and pinned Notes code but not this baseline or the scorer. Freeze the grader before reading the curator's cases. Keep the private material out of any worker packet. Anyone who sees it is ineligible as a blind worker.

## What counts

Use the same plan unchanged on fresh instances of the packed reference, the correct rewrite and each faulty implementation. Check the reference independently, including intermediate outcomes, the active reader and persisted edits. The correct rewrite must agree on public observations. A worker's wrong prediction is a false alarm. A fault counts only when the submitted final assertion distinguishes it. An unasserted earlier difference earns nothing. Distinguish invalid JSON or plans, false alarms, legitimate misses and broken experiments. A bad build, exception, timeout, missing evidence or a faulty control cannot earn credit. Validate each control with a privately supplied witness. Do not use witnesses as discovery results.

The last grader lost the difference between failure and success. Try a refusal reported as success with the same payload. Also try an earlier bad reply followed by a correct ending, and a correct rewrite with different object field order. Stop if the grader rewards either a crash or an unobserved difference, rejects legitimate behavior, or the sealed set cannot be checked. Verify the isolated prompt and receiver receipts separately from grading.

A later study would count distinct faults detected per proposal, invalid proposals, false alarms, misses, incomplete deliveries, time and cost. Before any live run, independently check the final prompt bytes, exact harness/profile/model and guide revision, access, budget, recipients and fresh sessions. Obtain separate approval. No live comparison, ranking or automatic resend in this PR.
