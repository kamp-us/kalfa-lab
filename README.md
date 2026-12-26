# Kalfa Lab

How can humans and agents build the software they intended to build, with increasingly shorter feedback loops, without sacrificing quality?

[One PR per independently reviewable experiment](AGENTS.md#one-pr-per-independently-reviewable-experiment). Keep each attempt and its result on that PR so the next reader can see what changed our minds.

## Challenge the tests

Run `sh lab/run` to compare handwritten and generated Save histories on the same packed Program. [How a miss becomes an ordinary test](lab/README.md) · [Round 1 results](lab/save/results.md)

## Program v1

Start with [Notes](examples/notes/Notes.ts) and [its caller](examples/notes/caller.ts). Run `sh packages/program/run` to try [the standalone package](packages/program/README.md). It builds here on Effect and tea, without the product.

### Earlier comparisons

[Run Notes on a patched product build](experiments/notes-save/packed/README.md). The same two files fail on the original package and work on a private build. Six storage failures show when Save can safely answer.

[Can a caller tell which note its Save created?](experiments/notes-save/README.md) Compare the same Save handler in the TypeScript draft and a pinned Kalfa runtime. [Follow two callers](experiments/notes-save/ownership/README.md) through reversed delivery, an absent shared list and a failed journal write.
