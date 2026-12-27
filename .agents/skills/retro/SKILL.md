---
name: retro
description: "Review a coding session or a set of pull requests and rank changes that would help the next run."
disable-model-invocation: true
---

# Retro

Find changes to the working environment that would have prevented a mistake, exposed it sooner or saved someone work. Run on request. A retro proposes changes. It does not grant permission to install hooks, change CI, spend money or merge.

## Run

1. **Set the scope.** Use the session or PRs the user named, otherwise the current session. Name the decision this retro should inform. Pin the revisions. If work overlapped, distinguish when code was written from when it was reviewed.
2. **Reconstruct the work.** Read the relevant turns, commits, earlier failed attempts, reviews, test output and final changes. For each important correction, name the promise, the example that broke it, who first noticed and what changed. Check the previous retro's proposed action against a later case. Mark missing evidence as unknown. Keep raw session material local.
3. **Inspect the environment.** Follow the repository's own commands from its instructions through the scripts, hooks and CI jobs that actually run them. Distinguish a check that is missing, one that exists but gets skipped, and one that ran but passed broken behavior. Note when no automatic check runs. Check each category below against the evidence.
4. **Challenge the top recommendation.** When safe, try the smallest counterexample and an unchanged or equally valid alternative in disposable copies. Record what each check saw, including any false alarm. If you can't run it, name the first test to try. A case learned after a scored round is a regression, not new discovery credit.
5. **Rank the candidates.** Lead with the most consequential failure that can still happen. Give the evidence, smallest change, cost or downside, confidence and how to tell next time if it helped. Distinguish changes already made from proposals. End with what an agent can handle, what still needs human judgment, and what the evidence cannot establish. Link to primary sources. Stop at the first decision that needs the user.

## What to look for

- **Automated checks.** For a mechanical mistake, prefer an existing executable check over another reminder. Test whether the usual command reaches it. Check what a passing run actually proves.
- **Review judgment.** Separate disputed intent from an implementation error. Give the reviewer an example that distinguishes the choices. A passing test cannot decide policy.
- **Navigation and access.** Where did someone reconstruct a decision, find the wrong version or lack a result? Point to the source at the point of need. Identify the smallest missing evidence before proposing more access.
- **Tool cost.** Look for repeated builds, reads, questions and handoffs. Report measured costs separately from estimates. Elapsed time is not human attention.
- **Instructions and no-ops.** Compare local and global instructions with what actually happened. Keep one source for a rule. When suggesting guidance, say when to read it and how to tell the step is done. Prefer a short pointer to a second copy. A repeat miss warrants investigation, not automatic proof that the instruction had no effect.

Adapted from [tea-fabrika's retro](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/.agents/skills/retro/SKILL.md) and its [writing guide](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/.agents/skills/writing-for-agents/SKILL.md). [MIT license](../UPSTREAM-mattpocock-skills-LICENSE).
