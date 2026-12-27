# Would one blind Notes test catch a mistake the everyday test missed?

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

**What changes the decision:** predict at least one of the six proposals will expose at least one fault. The [frozen everyday example](prediction.md) detected none of three. If all six attempts complete and any valid test beats it, preserve the smallest such test and try a new independently withheld family before considering a broader comparison. Otherwise publish the negative result and inspect whether workers chose the wrong actions, checked too late or predicted the wrong behavior. Do not tune on this set and count a rerun as new discovery.

Keep the original answer and per-position evidence private. Record actual recipient, model, effort, prompt bytes, distinct sessions, elapsed time, usage, charges and completion state. Verify receipt at the receiving end, not just the outgoing request. Grade unchanged answers locally with the [existing grader](grade.ts) after collection. Report exact faults detected per proposal, valid misses, invalid submissions, false alarms and incomplete runs separately. A broken reference, control or missing receipt means no comparison. Never give credit for an earlier discrepancy the worker did not assert.
