# Can Records tell us which Save review result still applies?

Use the existing Lab Markdown without rewriting it. Compare the published package with the source revision used for our product comparisons. Both identify themselves as 0.1.1. Use the same folders and change one thing at a time. No model calls.

1. List the Save and Find notes. Can a reader distinguish the Find prediction and result from summaries alone? Try a wording from the body too. Prediction: paths distinguish them, identical headings do not. Only the source build offers search.
2. Add a sample Save prompt and a sample run, then change just the prompt body. Restart the reader. Prediction: both records still have the same listings. A result tied to the exact original prompt should remain readable but not count as current. Compare a direct file read of the same prompt as the simplest alternative.
3. Put a fake answer key under an ignored folder inside the records. Prediction: the published build lists it. Check source listing and search independently. Move the key out of the worker's copy. Verify the copy contains only the assigned task. Do not treat search filters as access control.

Use Records for discovery if it finds the actual notes without requiring duplicate copies. Do not let it select a score unless it can distinguish changed inputs from unchanged ones. Compare what a person can find with what the scorer must check. Keep this separate from Program and the installed delegation tool.

## Follow-up before rerunning

[Can pointed out](https://github.com/kamp-us/kalfa-lab/pull/7#issuecomment-8109888014) that the original mock key was both hidden and ignored. That result alone cannot tell us why the source build skipped it. Keep the same two files in `lab/save/answers/` and `lab/save/.answers/`. Change only the root `.gitignore`: no rules, ignore both folders, no rules again. Reopen Records for each read. Check exact paths in listings and source search, and verify both files still contain the original marker each time.

Prediction: npm lists both throughout. Source lists and finds both, neither, then both again. If the hidden path is absent even without a rule, report that separately. An omitted listing is not a denied file read.
