# Can we tell whether a proposed Save test earns credit?

**Yes for this exercise. Don't rank models on it.** Keeping the calls fixed and switching off events is enough to catch the event dependency. The [task](task.md) gives away the switch. A handwritten answer already catches everything here. This measures whether the grader works, not whether a worker can invent a new check.

```sh
sh lab/run eval                  # Handwritten checks, no model or Squad dependency
sh lab/run eval /tmp/answer.json # Grade one answer as data. Nothing in it executes.
```

The worker supplies three calls and their expected replies. The notebook reopens before the third. The [grader](grade.ts) runs the plan on the packed Program, compares actual caller replies with the [independent Save rule](../save/rules.ts), and checks the applied writes and events in tea. A mismatch in the checked outcomes, replies, writes or events stops the run before scoring. So does a timeout. An invalid plan earns no credit. An expectation that rejects the original or a copy with reordered fields is a false alarm, even if it would reject every broken version too.

## When a correct note is still a failed Save

The [retro](../retros/first-six.md) found that the old grader accepted note 7 even when the caller received it **as an error**. The [Save comparison](../save/observe.ts) already kept the distinction. The grader had its own code that discarded it. The [new check](grade.ts) compares each Effect result with the independent rule before converting it to a worker reply. A bad reference stops the run. It does not count against the worker.

I changed only what the packed host returned, leaving the notes and events alone. Each row used a fresh copy. The old grader here is [the draft combined with main](https://github.com/kamp-us/kalfa-lab/commit/736d69c2740430cf4248eed9e9a4c6fedf81bed5), before this fix.

| Planted change | Old grader | New grader |
| --- | --- | --- |
| Numeric IDs return the saved note as an error | Scored 3/3 | Stopped, no score |
| Only the retry after reopen returns the saved note as an error | Scored 3/3 | Stopped, no score |
| Only the retry after reopen returns `InvalidNote` as a success | Scored 0/3 | Stopped, no score |
| A changed request returns `RequestConflict` as a success | Scored 0/3 | Stopped, no score |

For the first two rows use the [numeric plan](../retros/first-six.md#how-to-repeat-the-two-challenges). For the last two use `refused` in [calibrate.ts](calibrate.ts). The unchanged host still scores 3/3 and 0/3 respectively. Both are legitimate scores. Neither measures a model.

To reproduce the first row on either revision, export it into an empty directory. In `packages/program/src/lab.ts`, replace `return known.ok ? value : yield* Effect.fail(value)` with `return known.ok && !/^\d+$/.test(id) ? value : yield* Effect.fail(value)`. Run `sh lab/run eval plan.json` with the numeric plan. The fixed command exits 1 with `Wrong reference Save outcome`. `sh check` includes the [smaller regression cases](calibrate.ts) without modifying Program.

## What independent review caught after the outcome fix

The [first fix](https://github.com/kamp-us/kalfa-lab/commit/06742bd61f55a714b11314acb1d132b90f7220d2) still missed three cases. I reproduced each before changing it.

- Save `milk`, refuse a blank Save, then save `milk` under another key after reopening. The replies are 7, `InvalidNote`, 8. The swap control looked only at calls one and two, so it never swapped anything. With events on, the old grader reported no detections. The new one swaps 7 and 8, leaving the refusal alone. The [calibration](calibrate.ts) also covers a refusal first and a repeated 7 before 8.
- Skip the counter write when issuing 8. The numeric plan still returns 7, 8, 7. It scored 3/3 even though the next fresh Save could reuse 8. The grader now checks the persisted next ID on each successful Save and stops without a score on this copy.
- Force `invalid` or `false alarm` instead of a score on the second scripted repeat. Both passed as the intended miss. The [offline rehearsal](rehearse.mjs) now requires a scored answer before counting a hit or a miss. Both substitutions stop the rehearsal.

These are checks of the grader, not new worker discoveries. The latest-note control covers a successful A, a distinct successful B, then an exact retry of A. The swap control uses the first two different note IDs anywhere in the three calls.

## The first prediction was wrong

The [prediction](prediction.md) said that making the stored reply depend on `saved` would pass all existing checks. I first [substituted the event data for the answer](event.patch). On the original build the Save and Find comparisons passed, but only 18/19 package tests passed. The [wrong-reply control](../../packages/program/test/consumer.test.ts) stores note 7 and deliberately returns 8. The caller got 7, not the recorded reply 8. The command stopped before the process restart checks. This was already covered.

Then I [kept the handler's own reply but stored null if no event arrived](gate.patch). The caller gets `ReplyUnreadable` in that case. All 19 original tests, both restart probes and both Lab comparisons passed. The old no-output check still emits events. This is a hole in the tests, not a bug found in Program.

[The new package test](../../packages/program/test/consumer.test.ts) turns off both declarations. A and B each save milk. Reopen, then repeat A. The real package returns 7, 8, 7 and records two calls and no events. The second planted version fails on A with `ReplyUnreadable` (19/20 tests passed on the [original draft](https://github.com/kamp-us/kalfa-lab/commit/e06de68f2fee285a7fcf40aa6709f50b49e9037d)). No changes to Program or the author files.

Reproduce from the PR checkout. Use a fresh directory each time. First use `event.patch`, then `gate.patch`. To see the new check fail, use `gate.patch` with `ref=HEAD` and run the package suite first.

```sh
ref=02b09745c9d19c0a5faff7fc1f33175735a27dc4
fault=event.patch
tmp=$(mktemp -d)
git archive "$ref" lab packages/program examples/notes | tar -xf - -C "$tmp"
(cd "$tmp" && patch -p1) < "lab/eval/$fault"
(cd "$tmp" && sh lab/run)
(cd "$tmp" && sh packages/program/run)
```

## What the grader measures

This is a handwritten answer, not part of any prompt:

```json
{"events":false,"outputs":false,"calls":[["a","milk"],["b","milk"],["a","milk"]],"expect":[{"id":7,"text":"milk"},{"id":8,"text":"milk"},{"id":7,"text":"milk"}]}
```

After checking the real notebook, replay its replies through five local delivery variants. The original and reordered copy must pass. Then count differences for three planted mistakes. These are **simulated deliveries**, not five Program builds or a network. The two event patches above test real changes inside Program. The four outcome changes separately test whether the grader rejects a broken reference.

| Same calls, same assertions | Require event | Swap first two distinct successes | Third call gets latest instead of first |
| --- | --- | --- | --- |
| Both declarations | Miss | Caught | Caught |
| No output | Miss | Caught | Caught |
| No event | Caught | Caught | Caught |
| Neither | Caught | Caught | Caught |

One request repeated three times caught only the event fault. A refusal, conflict and repeated refusal caught nothing. An always-wrong answer and malformed replies earned no credit. [Calibration cases](calibrate.ts). The supplied format fixes the observer, equality check, call count and restart point. It cannot test overlapping callers, interrupted delivery, a new observer or a different restart schedule. A miss on a refusal-only history doesn't imply the test is useless for other faults.

## Rehearse with Delegation, offline only

```sh
# Optional. Supply a trusted local copy of the macOS Squad study's try.mjs.
sh lab/run eval --squad "$SQUAD_LAUNCHER"
```

The [rehearsal](rehearse.mjs) needs that separate study, its local Kalfa install and prerequisites. The grader itself does not. The launcher is trusted executable code, never a worker answer. The tested `Squad.ts` SHA-256 was `6e9d0363bf8829b94ea7459b8f0f0ded9b91977ac072fc1cb84a3332efb0bb6b`. We use its `prompt` and `assess` plus the actual `@kalfa/agents` one-turn path in a disposable project with network and subprocesses denied. The receiving programs are scripts. No real accounts, provider calls, installs into Pi or access to live jobs.

Four [guide drafts](prompts.mjs) × three prompts × two repeats = 24 scripted turns. Each pair intentionally returns the same known hit then miss. Reverse prompt order for the second round. Check the receiving sessions separately from local session IDs. Missing replies, duplicate receiving sessions, changed prompts, mismatched targets and unknown outcomes cannot give a passing batch. No automatic resend. This exercises transport and grading, not prompt quality or confidentiality. The scripts have canned answers. They are not blind workers.

## Before spending anything

The ordinary prompt is [only this task](task.md). The shared prompt adds one testing instruction. The adapted prompt also includes one model-specific suggestion. Each draft links its official guide, checked Dec 26, 2026. They are our adaptations, not tested recommendations for this task. Opus's numerical advice concerns short numerical answers, Sonnet's JSON advice depends on thinking and output settings, Fable's advice concerns scoped limits, and Astra's concerns verification. This rehearsal tests none of those provider settings.

A live study needs a different withheld family, not another run of these answers. Freeze the cases, grader, implementation, proposed wording, exact harness, profile, model, effort, limits and cost cap first. Provide only the public assignment and selected instruction, no repository, earlier attempts, grader or answer key. Hold access and budget fixed. Count invalid answers, distinct detections, misses, false alarms and incomplete runs separately. Track actual time, cost and human corrections. A missing guide, receipt or repeat is not a pass. No live roster or spending authorized.

We kept the silent Save regression because the second fault passed the previous suite, dropped the first fault as a discovery target, and will test whether agents can propose checks beyond the choices we handed them.
