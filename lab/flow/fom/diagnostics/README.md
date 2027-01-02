# Which `$proposal` should I fix?

Two Overnight files fail at the same read. In one, the script never named a proposal. In the other, `$proposal.patch` on line 9 is correct. Changing that read would leave the actual problem on line 12.

```fab
  $comment -> @repair:propose
  $proposal -> { patch: $proposal.patch, comment: .comment } -> @verifier:verify

  on NeedsDecision (
    -> { commentId: $comment.id, reason: $proposal.patch }
    -> @pr:flag
  )
```

From the repo root with Node 26 and pnpm 12:

```sh
sh packages/program/run --diagnostics
```

This prints the [broken scripts](cases.mjs) and real compiler reports as JSON, runs the saved repairs and tests deliberately altered reports. No model calls. `sh check` includes the ordinary tests, without the altered reports. `sh packages/program/run --fom` separately runs the restart and interpreter checks.

## What the command receives

The [file checker](../overnight.ts) and `start` use the same code. The [handler grammar](../../../../packages/fabsh/src/internal/handler.ts) keeps the reader's token offsets. Source locations count lines and UTF-16 columns from one in the original file, including the imports. A missing alias in the refusal path prompts a look at the already checked success bindings. That lookup can explain an error, never make the value available.

The [typed errors](../name-error.ts) keep the alias. The [same generic command](../../../../packages/diagnostics/test/command.ts) used in the earlier [demo](../../../diagnostics/locations/demo/README.md) receives the code and locations as fields. In the serialized report the name appears in the message, not as a separate alias field. In that demo the caller chose the lines. Here the compiler chooses them. The plain `Unknown name $proposal` at `76f3d38` becomes:

| Full file | Code | Bad read | Declaration | Handler |
| --- | --- | --- | --- | --- |
| Never named | `fabsh/unknown-name` | 12:42 | absent | absent |
| Only named on success | `fabsh/unavailable-value` | 12:42 | 9:3 | 11:3 |

Both reads can use `.reason` from the refusal. The checker suggests a concrete read only for a single refusal mapping when the same field exists in both the refusal and the next input with the same schema. The suggestion is local advice, not a guarantee that the rest of the script is correct. Anonymous handler fragments still throw plain errors. Syntax, field and other compiler failures have not been converted. This is not an edit API or a check against a changed file.

## First attempts

[Prediction](prediction.md) · [Identical task](task.txt) · [Actual submissions](attempts) · [Behavior check](outcome.mjs)

Each row used a different fresh `gpt-6.3-astra` agent. The tool records show two reads and one write each: `overnight.fab`, `report.txt`, `fixed.fab`. No one could try the compiler or ask for a second turn. We kept the five distinct submissions for eight attempts. A repeated link means the files were byte-identical. The explanation column summarizes what the agent said, not what the tests inferred.

| Trial | File and evidence | Explanation | First edit and observed behavior |
| --- | --- | --- | --- |
| 01 | Absent, old message | Correctly noticed the name was never declared. Guessed the syntax. | [Added `as $proposal`](attempts/bind.fab). Rejected at `as`. |
| 04 | Success only, old message | Suspected the valid line 9 read. | [Changed it to `.patch`](attempts/success.fab). Line 12 still failed. |
| 02 | Absent, full report | Correctly distinguished passing a value from naming it. | [Changed line 12](attempts/absent.fab). Both paths worked. |
| 03 | Success only, full report | Connected lines 9, 11 and 12: refusal skips the successful result. | [Kept line 9 and changed line 12](attempts/refused.fab). Both paths worked. |
| 05 | Absent, hint hidden | Recognized the missing name but guessed how to bind it. | [Added `as $proposal`](attempts/bind.fab). Rejected. |
| 06 | Success only, hint hidden | Understood the branch and guessed the refusal provides a reason. | [Used `.reason`](attempts/refused.fab). Both paths worked. |
| 07 | Success only, revised message | Correctly identified the success-only read. | [Used `.reason`](attempts/refused.fab). Both paths worked. |
| 08 | Named refusal, revised report | Recognized that the refusal has its own value. | [Used `$decision.reason`](attempts/named.fab). Both paths worked. |

Only 01–04 belong to the original comparison. Compile the same two files at [the freeze](https://github.com/kamp-us/kalfa-lab/commit/1b72dd0960034d9d9aee9fddb76cfce983e51928) to recover those reports. For 05–06 we removed only `hint` from the displayed JSON, not from the package. For 07–08 the message says the success value is unavailable at this read, since a later handler mapping can reuse the name. The named case starts the refusal mapping with `$decision ->`.

The full reports included the replacement. This trial cannot tell us whether the codes, positions or wording alone helped. One agent per input is too few to estimate success rates. It says nothing about unaided human readers. To repeat it, use a clean folder per trial, the [same task](task.txt) and only the two input files. Compare the explanation to the source. Run the submitted file, unchanged, through `verify(text)`. The automated replay checks the saved edits, not future readers.

## When the hint fixed one error and left another

[Can pointed out](https://github.com/kamp-us/kalfa-lab/pull/63#issuecomment-8237238168) that `$proposal -> @verifier:verify` names the result but never reads it. An independent reader given the report at `21ab46d` fixed line 12 and got `Unused name $proposal` on line 9. The new hint also asks the reader to remove only the unused name. A second fresh reader kept `-> @verifier:verify` and used `.reason` in the handler. The [direct-call test](unused-builder.test.mjs) reproduces the two submitted files exactly. The second passed both receivers and repeated reopens. These two follow-ups used the same task as the original eight, not a retry by the same reader.

The checker consults the actual success binding after checking that path. The original mapping reads `$proposal.patch`, so removing that name would be wrong. Both the [builder](unused-builder.test.mjs) and [independent verifier](unused-blind.test.mjs) caught the earlier omission, a version that recommended removal unconditionally and one that limited the advice to direct calls. Both accepted the revised checker and an equivalent scope copy.

## Which value does a bare field read?

[Can also asked about later mappings](https://github.com/kamp-us/kalfa-lab/pull/63#issuecomment-8237314987). After `-> { why: .reason }`, the next mapping reads `.why`. Recommending a field from the original refusal there led to `Unknown field .reason`. The checker now points to the previous mapping or an already bound name. If the first mapping named the refusal `$decision`, `$decision.reason` can still work.

[A named input can change that advice](https://github.com/kamp-us/kalfa-lab/pull/63#issuecomment-8237501520). If the next mapping names the incoming value `$details` but has not read it, a bare `.why` leaves that name unused. The hint points to `$details`. Reading `$details.why` works. If the mapping already used `$details.id`, the bare read works too.

The first test drafts assumed every first mapping could get a specific suggestion, even with later mappings. That would use the final call's input to guess what an intermediate mapping needs. We kept the existing single-mapping restriction. The [regressions](later.test.mjs) distinguish the first, second and third mappings, and run the repairs against both receivers.

## A typo can look like a request for a different value

[Can’s third case](https://github.com/kamp-us/kalfa-lab/pull/63#issuecomment-8237416586) was `reason: $commment.body`. Both `$comment.body` and `.reason` compile, but they send different text. If a name in scope offers the requested field, an unknown-name report keeps the spelling advice. It does not assume the author meant to change fields. The [regression](spelling.test.mjs) checks the other direction too: a name on the success path cannot offer a field to the refusal. The independent test initially expected the hint to name a replacement. We do not promise to pick one.

## What counted as a repair

For each accepted edit, independently check the calls in order: Feedback gets `c17` and its refusal reason, Checks gets the original comment `c42` with its patch, then Feedback gets `c81` and a different reason. Reopen twice after each input. Check that no more work ran, the findings and events agree, and the same Feedback notebook received the original comment and its flag. The Lab uses local Programs and controlled responses, not a live review service.

[Review](repairs.test.mjs) caught an important difference. Moving only `flag` to a second Feedback instance passed the first callback and event checks. The original notebook got no flag. The revised check reads both logs. It also rejects moving only `commented` and accepts moving both together. That constraint belongs to this repair task, not the language. Both `$comment.revision` instead of the ID and `$comment.body` instead of the refusal reason compile, but fail at the receiver.

## What the checks missed

The builder and a verifier who saw only the contract wrote [21](builder.test.mjs) and [16](blind.test.mjs) cases independently. Both stayed within 140 nonblank lines, 24 calls and 20 seconds per version. A third author supplied [nine altered reports and two good alternatives](variants.mjs). Both suites caught all nine and accepted the original, reordered relationships and changed wording. This tests the reports after collection, not arbitrary compiler faults. The first older FOM run stopped at 49/50: it required the obsolete `Unknown name` text. Its [replacement](../restart.test.mjs) checks the actual classes and that neither failure creates a job.

Both suites missed bad advice. `.patch` fails outright. `$comment.body` runs and sends the wrong reason. Always suggesting `.reason` would also be wrong for `commentId`. A later check only looked for `.reason` in the advice for that field and passed a warning **against** using it. The [follow-up](advice.test.mjs) now pins two specific, tried instructions. A wording change needs review, not a parser for English. The new checks catch all four alterations.

The first advice also made an existing `$decision` binding unused. The named case now recommends `$decision.reason`, and a fresh reader used it successfully. Next time, try the advice in a second valid context before review, especially when two fields share a type. Keep the recipient check even when the displayed result looks right.
