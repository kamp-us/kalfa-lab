# Can Records tell us which Save review result still applies?

**Use Records to find the experiment. Check the exact inputs before reusing a score.** A listing showed the same “Save review: 1 of 1” after I changed the instruction from checking the caller's reply to checking the shared list. The result was synthetic. No agent ran.

Run `sh experiments/records/run` with Node 26, pnpm 12, npm and `gh` read access to both repos. It uses temporary copies of [the Lab notes](https://github.com/kamp-us/kalfa-lab/tree/02b09745c9d19c0a5faff7fc1f33175735a27dc4/lab) and [the product source](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/records). [Prediction](prediction.md) · [Checks](check.mjs)

| Observation | npm 0.1.1 | Source marked 0.1.1 |
|---|---|---|
| Four existing Save and Find notes listed | Yes | Yes |
| Distinct summaries for the Find prediction and report | No | No |
| Ignored answer key listed with its revealing summary | Yes | No |
| `@kalfa/records/Search` | Not exported | Literal text search |
| Listings change when only prompt body changes | No | No |

I initially expected `false event` to find the Find report. It returned nothing. The report says “false `saved` event”. Only the literal phrase of those two matched. Search is useful for exploration, not for selecting every required case. A folder kind also skips its own README, though it lists the one under `find/`.

The direct text comparison caught the changed prompt. It does not check a different model, guide, grader, implementation or missing run. Keep those checks in the evaluation plan. The worker copy contained just the assigned task, no answer key. That tests what we copied, not whether a live worker can read other directories. Keep hidden cases outside the worker's access, regardless of ignore rules.

The separate [public package draft](https://github.com/kamp-us/tea-fabrika/pull/4844) prepares Records and CLI 0.2.0. I repeated the source checks with those locally packed versions in a clean npm project. They passed. The CLI initially refused to start without a package manifest in the sample repo. With the consumer manifest at its root, `kalfa records list lab` returned four notes and `kalfa records search` found the report by its literal phrase. The script compares the earlier npm and pinned source builds, not a live release.

Keep the existing Markdown and its paths. Drop the idea of using a listing as a cache key. Next test whether someone unfamiliar with the run can find the right evidence faster than with the existing README. No current evidence of time saved.
