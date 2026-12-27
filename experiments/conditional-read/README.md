# If a retry skips the preview, who gets its saved answer?

**The final page got the preview's `dark` and opened successfully.** The temporary host matched by execution position, Tool name and input. All three matched. Which page asked did not.

[Current one-read host](../../packages/program/src/internal/tool.ts) · [Author](attempt.ts) · [Parent checks](check.mjs) · [Prediction](https://github.com/kamp-us/kalfa-lab/commit/546a8c2c49721b5dbe8d6b43aa9309f64211c728)

## Prediction before the experiment

Use the same temporary packed Program as the [three-read trial](../three-reads/README.md), without changing the host. A caller wants the theme chosen for the final page, not the preview. The author runs the same `read` Effect for a cover, an optional preview, then the final page. The preview setting is an ordinary condition supplied anew on each open. This is deliberate: neither tea nor Program has agreed to pin the setting or guess what a changed sequence means.

The previous test checked a fresh third call **in a fixed sequence**. The closest miss would be trusting the result at the third line without checking which earlier calls actually ran. Record the intended role when a call starts and the value that reaches that role before another step can hide it. Check outside the child, including on refusal. A correct final refusal could still follow a wrong intermediate result.

Save `light` for the cover, then `dark` for the next call, and stop before completing creation. Use two byte-identical copies of each journal: resume with the same setting, or flip only the setting. The file now says `blue`. Also try the reverse change and a switch after all three calls were saved. Compare the full journals, reader calls, staged values and outputs after another open with no file.

- With preview still enabled, the final call should read `blue`. With preview still disabled, final should recover its own `dark`.
- After disabling preview, I expect final to receive preview's `dark` even though it has never run. After enabling preview, I expect it to take final's `dark` and final to repeat. After three saves, skipping preview may deliver the wrong answer inside the initializer before the unused-answer guard refuses creation.
- As a contrast, give only the preview a distinct Tool name from the start. I expect a changed sequence to stop at the mismatch, not silently repair itself. Restore the prior setting on a refused journal and check it can finish. No public identity or migration API selected.

Challenge the checks with a mislabeled recipient, missing refusal evidence and a different retry seed. Accept a copied value. This is a limit of the temporary position-based host, not a prediction of a new tea bug.

## Result

Run `sh experiments/tea-candidate/run --program` from the Lab root. It uses the [pinned tea build](../tea-candidate/program.md) and the same temporary three-call package as the fixed-order trials. No new runtime change. The command succeeds when it reproduces the outcomes below, including the wrong deliveries. `sh check` still uses published npm dependencies.

```ts
yield* page("cover", read)
if (setting === "on") yield* page("preview", preview)
yield* page("final", read)
```

In the shared case, `preview` is the **same Effect** as `read`. It receives only `{ path: "theme.txt" }`. The role belongs to the author. In the contrasting case, preview uses a Tool named `PreviewTheme` from the very first run. The implementation, parameters and result type are identical. We never rename a Tool halfway through recovery.

For each row, each Tool mode starts two separate processes from copies of its own saved journal. The shared and named modes start from separate journals. The file says `blue` for both. The parent compares the actual serialized records at startup, not just the folder names. The cover always recovers `light`.

| Already saved | Unchanged setting | Flipped, shared Tool | Flipped, distinct preview name |
| --- | --- | --- | --- |
| Cover, preview `dark` | Final reads `blue` | Final gets `dark` without reading | Refused before final gets a value |
| Cover, final `dark` | Final recovers `dark` | Preview gets `dark`, final rereads the file and gets `blue` | Refused before preview gets a value |
| Cover, preview `dark`, final `blue` | Final recovers `blue` | Final gets `dark`, then creation is refused | Refused before final gets a value |

In the last row the initializer stages the wrong value, but the unconsumed third answer prevents publication. No client saw that value. Restoring the old setting let every refused notebook finish. Every completed notebook then reopened without the file. The parent checks each read, the role that receives each result, staged data, exact refusal or output, answer IDs, application records, checkpoints, confirmation and both pre-output journals.

Why might the first two rows fool us? The flipped result is precisely what we would expect from the **other** unchanged history. A final list can look completely reasonable. And the journal cannot tell the two roles apart from the saved Tool name and input. Tea returned exactly the numbered results the host asked for.

## Roadmap · 3 of 4: creation and recovery

Lab Program still allows one read. The experiment establishes a limit of the fixed-order approach, not a new guarantee. We can now check which role received an answer even when a later refusal hides it. Before reviewing the whole author file and client, decide what should stay fixed on retry and what must be checked again.

## What changes after this review?

The builder reused the last review's rule: inspect results outside the operation expected to fail. [Omit the refusal evidence](refusal.patch) and a silent exit with the same journal fails. [Omit delivery evidence](receipt.patch) or [mislabel the recorded recipient](recipient.patch) and even a correct-looking page list fails. [Substitute the other two-answer journal](seed.patch) and the comparison fails on the actual start records. [Copy a value](copy.patch) and all twelve resumes still match. Apply one control per disposable copy with `git apply --unidiff-zero experiments/conditional-read/seed.patch`, then run the packed command.

The first checker incorrectly assumed that every save is immediately followed by its application. The final Tool answer and `init_ok` can both be saved first. The final checkpoint covered message 7, not 8. Check each checkpoint against the position of its actual source message. Independent review also noted that printing before reopen did not show that reopen passed. Each result line now follows that check.

Keep the paired histories. A distinct name detects this particular switch but cannot decide whether the new setting is valid. It is not a migration mechanism. Next, try saving an ordinary preference explicitly while keeping permission live. Don't freeze permission as a side effect of remembering the preference.
