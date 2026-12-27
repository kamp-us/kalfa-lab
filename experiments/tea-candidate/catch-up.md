# Can Watch catch up before it answers?

## Before the run

[The earlier Watch timing](https://github.com/kamp-us/kalfa-lab/pull/24) began with all 266 changes already applied. It tells us nothing about catching up after downtime. Keep the same two deleted folder files, pinned tea candidate, default settings, actual list of changes and verified 39-path reply. Change what is waiting at launch.

Compare a fresh replay of the earlier-work control with a restart where Watch has saved the second folder and then all 266 changes have been queued while the worker is down. In both cases the second folder still needs applying. In the new case no change has been applied yet. Use the same input order and count repeats. This is a comparison of two restart situations, not the isolated cost of an append. The starting journals and checkpoints differ.

Tea must restore the saved folders. Watch must include every matching change exactly once in its first complete list. At the receiving end time launch to complete reply, plus opening the journal through computing that result inside the child. Six fresh processes per situation, alternate which goes first. Record all samples, not just the fastest. I expect more time inside the worker with a backlog. No speed threshold. Do not compare medians from different runs as if they were paired.

The last mistake was accepting the right answer from the wrong starting journal. Check each copy before starting its clock. Independently count queued and applied changes and check their identities and order. Verify the new applications, default checkpoints and confirmation against the original messages after the worker exits. Try swapping a journal and its label together, dropping an unrelated change that cannot affect the output, and replying before the final matching change. A copied list must still pass. A broken or missing trial is not a fast recovery.

## The caller waited longer in all six pairs

On a clean build, the median time to the first complete Watch reply was **227.5 ms** with the changes already processed and **344.1 ms** with all 266 changes waiting. The difference between medians was about 117 ms. Individual pairs differed by 101 to 284 ms. This compares two restart situations on one machine, not just tea's recovery code. The waiting worker has to process the changes and write two checkpoints. The earlier-work case already has them.

```sh
sh experiments/tea-candidate/run --catch-up
```

Run in a Lab checkout with history through [the batch's last commit](https://github.com/kamp-us/kalfa-lab/commit/605a11cc610f6e9d8756e8ef6f882a1bc0c913af). If running from a source archive, pass a checkout path after `--catch-up`. [Build requirements](README.md#replay) · [Timing checks](time.mjs) · [Worker](watch.ts) · [Raw samples](catch-up-samples.json).

The runner builds [tea at 25e8ef0](https://github.com/kamp-us/tea/commit/25e8ef0ab8107add016cba178af16db2126fe45b) and checks the installed package against that build. These local medians are in milliseconds on an Apple M2 Max, macOS, Node 26.13.0. The first two runs used an existing tarball of that commit. Each run alternated which case went first across six pairs of fresh Node processes. The raw samples retain slow launches. The parent copies and inspects each journal before timing, so the filesystem is warm.

| Run | Launch to reply: processed | Launch to reply: waiting | Journal open to list: processed | Journal open to list: waiting |
| --- | ---: | ---: | ---: | ---: |
| First draft, no count in reply | 220.4 | 331.9 | 16.4 | 125.0 |
| Count checked | 225.9 | 338.7 | 17.4 | 128.0 |
| Clean build, count checked | 227.5 | 344.1 | 16.7 | 138.2 |

The outer clock starts just before launching Node. It stops when the caller receives the full line, not at process exit. The inner clock excludes module loading and stops after building the list, before counting all changes for the check. Neither clock includes the earlier preparation of a crash, detecting downtime, a network or a UI. This was a local example running directly on tea, not the installed product. No user latency target was tested.

Both cases started with the second folder saved but not applied, its source file and the first one gone. The waiting journal had 272 entries, including 266 unapplied changes. The other had 538 entries. Both ended at 540. We check the actual copy before starting the clock. After exit we check the original entries, each new application in order, both checkpoints against the covered messages and state, and one matching confirmation. The caller must receive both original folders and all 39 watched paths with their exact counts for 49 matching changes.

## What changes after this review?

The last review taught us to verify the starting journal. Swapping in the earlier-work journal along with its expected copy now fails. But the last matching change is number 232. The list stays correct for the remaining 34 changes. I flagged that gap during implementation. The builder demonstrated that skipping the last unrelated change passed the list and journal checks. The parent now also checks the total from the same state that produced the list. This verifies progress, not every unrelated path's individual count at reply time.

In separate disposable copies apply `git apply --unidiff-zero experiments/tea-candidate/early-reply.patch` or another patch below and rerun. The first attempt at an early response emitted twice and failed for that reason. The retained [single early reply](early-reply.patch) supplies the expected delivery and folder names deliberately. It returns the right visible list and goes on to finish all the work, but fails with `232 !== 266`. [Ignoring the last change](missing-change.patch) also fails. [Copying the result](copy-list.patch) passes.

Keep the check at reply time. The extra time for real pending work doesn't establish a tea defect. Return to the Program Tool example unless a concrete blocker emerges. Verify the published package separately when available.
