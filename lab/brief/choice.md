# What can I do when the notebook check can't tell?

```fabsh
desk with { book: @mine } as one
desk with { book: @other } as two
```

These are the [existing caller examples](README.md), not syntax implemented here. A script author wants to know which choice needs attention, why, and what they can actually do next. Testing a message means trying the action it suggests. Don't start either job merely to explain a choice.

## Before testing

[Chief 2's original refusal](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-replace/library.test.ts#L133-L144) suggested a migration the caller had nowhere to supply. Read, not rerun. [Last time](positive.md), two choices were left at `unknown`: a valid rebuilt integer and a bounded number that admits `8.5`. A manual launch showed the missed opportunity. [The read comparison](policy.md) showed a late refusal was possible. Neither gave the script author a usable choice.

Compare a single “can't verify” message with one that names the job, role, provider, output and reason. Keep just two already resolved selections in the test, not a shell or a resolver. Try these proposed actions: choose a known compatible output, or, only if no mismatch is known, explicitly check every fresh list for this selection. Don't treat an unknown match as a proven mismatch or turn a check into a global override. No policy, parser, public API or syntax adoption.

Prediction: a concrete counterexample can rule out one offer without reading it. `8.5` cannot settle the other offer. An unrecognized reader may work or may return a different fraction later. Exercise both. Stop without setup by default. Try the proposed action on just one selection. Change which job and provider were selected. Check actual setup, provider visits, delivered lists, fresh replies, replay after repair and reports. A stale choice must not quietly target the other job. Ask a reviewer for a plausible mistake and valid alternative. This measures whether a suggested correction works, not human comprehension.
