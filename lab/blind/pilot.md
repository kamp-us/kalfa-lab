# Would one blind Notes test catch a mistake the everyday test missed?

Historical proposal only. No live pilot ran. The [original cases](README.md) are now examples, not unseen tests. Don't run this proposal on them.

**Proposed, not cleared to run.** Prepare the comparison offline. No provider requests, account checks, new installs or paid calls. Merging a plan does not approve a run.

## Decide before testing the handoff

The [Records experiment](https://github.com/kamp-us/kalfa-lab/pull/7) showed that an unchanged label can hide an important change. The Lab must not give a model-specific prompt to the wrong model. The local menu can say `opus` even when the approved guide names a particular release. Try the actual installed model selector on the exact name and its short alias without starting Claude. Check the proposed prompt text against the three previously reviewed Notes prompts, including repeats. A matching title, matching text or even a successful script rehearsal cannot certify a live recipient.

My prediction: a short name will pass the installed selector while the exact release will not. If the selected release cannot be verified before delivery, stop. Don't substitute the alias. A guide written for another model, version or environment does not qualify.

## First study, if separately approved

Use **one model, six independent proposals**. Target `claude` / `max` / `claude-opus-5-6`, medium effort. Start with Opus because the Lab has a sourced guide for that release and the local menu names Opus 5.6. Those are reasons to check it, not proof it is available. Do not substitute Sonnet, Fable or another host. This limits subscription use and keeps the model constant. It tells us nothing about which model is best.

- Ordinary: the [assignment](task.md) alone.
- Shared: prepend the common instruction to choose a plausible mistake and a caller-visible consequence.
- Adapted: also prepend the [Opus calculation advice](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6#have-the-model-work-out-calculations) in our own words. This wording is our hypothesis, not a vendor result.

Run ordinary, shared, adapted, then adapted, shared, ordinary. One fresh session and one JSON answer per position. No retries, examples, earlier answers, tools or feedback. Don't stop early for a hit or a miss. Two tries per wording let us see a repeat, not declare a winner. The curator, builder and reviewers have seen private material and cannot serve as subjects.

**Budget:** six sequential single-turn submissions at most, 150 seconds per turn and 15 minutes total from the first start. Use included Claude Max quota only. No paid overage, alternate billing, fallback or automatic follow-up. Six turns is not a token cap. Verify that additional charges are disabled and that a single submission cannot silently retry; otherwise send nothing. A timeout does not undo a possible delivery. Record each start against the budget before sending and never repeat an uncertain attempt, even after a restart.

**What changes the decision:** predict at least one of the six proposals will expose at least one fault. The [frozen everyday example](prediction.md) detected none of three. If any delivery is incomplete or the experiment breaks, stop and report an inconclusive run, not a negative result. With all six replies and sound evidence, a single valid hit is enough to preserve the shortest successful test (fewest actions, then earliest position) and try a new independently withheld family before considering a broader comparison. With six replies but no valid hit, report that result and inspect whether workers chose the wrong actions, checked too late or predicted the wrong behavior. Do not tune on this set and count a rerun as new discovery.

Example: the second test catches a mistake. The sixth session times out. Keep the second test's observation, mark the run inconclusive and send nothing else. Neither a reported win nor a reported zero would describe that run.

Keep the original answer and per-position evidence private. Record actual recipient, model, effort, prompt bytes, distinct sessions, elapsed time, usage, charges and completion state. Verify receipt at the receiving end, not just the outgoing request. Grade unchanged answers locally with the [existing grader](grade.ts) after collection. Report exact faults detected per proposal, valid misses, invalid submissions, false alarms and incomplete runs separately. A broken reference, control or missing receipt means no comparison. Never give credit for an earlier discrepancy the worker did not assert.

## Offline result: do not send

The installed Delegation selector accepted `opus` and rejected `claude-opus-5-6`. The adapter checks the session against the selected string. Comparing `opus` against `opus` would not establish the specific release. We did not query a live model list. This says nothing about which models the account can use.

The [replay](pilot.mjs) calls the existing Squad prompt builder and the installed Delegation model selector, not the provider. It checks the exact sources before importing them. The practice guide does not match a live destination. The proposal explicitly targets the named release with guide `notes-opus-proposal/1`, retaining the same rationale and [wording](../eval/prompts.mjs). The three texts matched the earlier scripted run byte for byte: 1,506, 1,689 and 1,770 bytes, then the reverse. These are assignment bytes, not a measurement of provider-added context or tokens.

```sh
# Node 26. Paths are to the two trusted local modules used in this comparison.
node lab/blind/pilot.mjs "$SQUAD_TS" "$DELEGATION_MODELS_TS"
```

`SQUAD_TS` is the local Squad study's `corne/libumutopia/Squad.ts`. `DELEGATION_MODELS_TS` is the daily Delegation installation's `delegation/models.ts`, not the newer source draft. A successful replay proves the mismatch and prints `BLOCKED`. It cannot send anything. A changed source needs a fresh review, not an updated number pasted over this comparison.

Before any live request:

1. Verify the exact release and effort **before** the assignment leaves the operator. Recheck them on completion. Test a different release under the same alias, with zero deliveries expected.
2. Use the existing Delegation and Kalfa Agents path for one independent turn at a time, not the ordinary writer and reviewer job. Verify no history, study files, prior responses, worker tools, extra grading instructions or automatic repairs reach the participant. The [macOS script check](isolation.md) does not prove that for a live adapter.
3. Verify the usage limit, timing, receive-side evidence and no-resend behavior on that path. Before opening any session, bring the exact settings, costs, inputs and remaining limits back for approval. If the evidence isn't available, keep the pilot blocked.

## Does the newer adapter solve it?

Not by itself. The [second check](selection.mjs) uses a disposable copy of the newer Delegation source, not daily Pi. The check uses the trusted Squad launcher on macOS and in-memory scripts with no network access. The only message is `Sample only.` No study input or grader goes to these scripts.

```sh
node lab/blind/selection.mjs "$SQUAD_LAUNCHER"
```

| Script offers | Requested by the check | Messages taken | Messages received |
| --- | --- | ---: | ---: |
| `opus` only | Exact release, medium | 0 | 0 |
| Exact release, no effort setting | Exact release, medium | 1 | 1 |

The newer adapter checks model IDs. It has no effort parameter. Passing an extra `effort` field to that JavaScript function did not make it enforce medium. We counted the message in the receiving script. This is a missing condition for our experiment, not evidence that a live model ran at a different setting or that Delegation broke a promise it made.

Keep the six-turn comparison blocked. Next, try a small check in the existing Delegation path before it takes the prompt. An exact release with medium effort must get one sample, and a different release, different effort or missing setting must get none. Never weaken the requirement to fit the menu. Verify the live environment separately even if those checks pass.
