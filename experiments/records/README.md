# Can Records tell us which Save review result still applies?

**Use Records to find the experiment. Check the exact inputs before reusing a score.** A listing showed the same “Save review: 1 of 1” after I changed the instruction from checking the caller's reply to checking the shared list. The result was synthetic. No agent ran.

Run `sh experiments/records/run` with Node 26, pnpm 12, npm and `gh` read access to both repos. It uses temporary copies of [the Lab notes](https://github.com/kamp-us/kalfa-lab/tree/02b09745c9d19c0a5faff7fc1f33175735a27dc4/lab) and [the product source](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/records). [Prediction](prediction.md) · [Checks](check.mjs)

| Observation | npm 0.1.1 | Source marked 0.1.1 |
|---|---|---|
| Four existing Save and Find notes listed | Yes | Yes |
| Distinct summaries for the Find prediction and report | No | No |
| Ignored mock keys listed with their revealing summary | Yes | No |
| `@kalfa/records/Search` | Not exported | Literal text search |
| Listings change when only prompt body changes | No | No |

## What kept a key out of the listing?

[Can caught a gap](https://github.com/kamp-us/kalfa-lab/pull/7#issuecomment-8109888014) in the [original test](https://github.com/kamp-us/kalfa-lab/blob/76bc2c44b850b1f2a897813da78a11f2650d267a/experiments/records/check.mjs#L21-L23). The only key was inside `.answers/` and also ignored. I put identical mock keys in `answers/` and `.answers/` and left both in place. With neither folder ignored, the pinned source listed and found both keys. Ignoring both hid both. Removing the rules brought both back.

I then changed one rule at a time to catch a filter that hides too much. Each row uses a fresh Records reader over the same files.

| Root `.gitignore` covers | npm list | Source list and search |
| --- | --- | --- |
| Neither folder | Both | Both |
| `answers/` only | Both | `.answers/` only |
| Both | Both | Neither |
| `.answers/` only | Both | `answers/` only |
| Neither again | Both | Both |

The leading dot alone did not hide either key. Direct reads still returned both files in every round. Records decides what to show, not what the worker may read. The [separate receiver check](https://github.com/kamp-us/kalfa-lab/pull/12) tests actual permission denials in one local environment.

## What stayed the same

I initially expected `false event` to find the Find report. It returned nothing. The report says “false `saved` event”. Only the literal phrase of those two matched. Search is useful for exploration, not for selecting every required case. A folder kind also skips its own README, though it lists the one under `find/`.

The direct text comparison caught the changed prompt. It does not check a different model, guide, grader, implementation or missing run. Keep those checks in the evaluation plan. The worker copy contained just the assigned task, no answer key. That tests what we copied, not whether a live worker can read other directories. Keep hidden cases outside the worker's access, regardless of ignore rules.

The separate [public package draft](https://github.com/kamp-us/tea-fabrika/pull/4844) prepares Records and CLI 0.2.0. The original single-key checks passed with locally packed versions in a clean npm project. I did not run the two-key comparison against that draft. The CLI initially refused to start without a package manifest in the sample repo. With the consumer manifest at its root, `kalfa records list lab` returned four notes and `kalfa records search` found the report by its literal phrase. The script compares the earlier npm and pinned source builds, not a live release.

## A check on the runner itself

An independent reviewer asked what happens if `TMPDIR` sits inside an npm project. The first runner passed but added four dependencies, a lockfile and `node_modules` to a disposable parent project. The runner now creates its own manifest, passes that directory to `npm --prefix` and checks that the package is there. To repeat the check, create an empty temporary parent with a `package.json` containing `{"private":true}`, put `TMPDIR` under it and run the experiment. The parent manifest must be unchanged with no lockfile or `node_modules` beside it.

Keep the existing Markdown and its paths. Drop the idea of using a listing as a cache key. Next test whether someone unfamiliar with the run can find the right evidence faster than with the existing README. No current evidence of time saved.
