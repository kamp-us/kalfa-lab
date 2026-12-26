# Kalfa Lab

## One PR per independently reviewable experiment

Start with the question the PR should answer. Keep iterations on that PR until the experiment concludes. Open a new PR when a reviewer could accept or reject the next finding independently of the current one.

For example, reversing Save replies, removing the shared list and refusing a journal write all test whether each Save gets its own answer. They belong in the same runtime PR. How an author declares Save is a separate question, so it gets its own PR. Whether Find keeps a search private belongs in a new PR.

After each meaningful experiment result, update the relevant open lab PR, including failures and inconclusive runs. Push the smallest runnable example and refresh the PR description with the result, the replay command, and what still fails or remains untested. Verify the remote commit and links before reporting it as published. Keep the history of earlier results.

When the experiment concludes, record what to keep, revise or discard and why. Preserve failed attempts, rejected alternatives and any unanswered questions. A negative result can conclude an experiment. Merge the lab PR only after review and authorization.

Separate agreed behavior from the implementation under test. A passing experiment does not approve an API or ship a product fix. Product changes get a separate PR in `kamp-us/tea-fabrika` with their own tests and no dependency on this private repo. Keep private notes, local paths, credentials and scratch output out of PRs. Do not publish product changes without authorization.
