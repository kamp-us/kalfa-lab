# How much does the gap between saving and applying an answer matter?

## Before the run

[PR 22](https://github.com/kamp-us/kalfa-lab/pull/22) queued unrelated updates between saving `milk` and applying it. That also put a checkpoint for each update between applying `milk` and applying `bread`. The proposed fix recovered both answers. Did the journal return more entries because the first answer was far from its application, because many checkpoints followed it, or both?

Add a third schedule. After saving `milk`, restart just long enough to apply it and look it up, then exit before saving anything else. Inspect the journal there. Queue the same 0, 32 or 512 updates as before, restart to apply them and save `bread`. Compare the **restart after saving `bread`** across schedules, not the ordinal number of the restart. The extra process is deliberate. All cases use a fresh process at the measured point, the same pinned tea candidate and a checkpoint on every application.

Tea promises to keep the original answers while the delivery is unfinished. The rest is a prediction about [this implementation](https://github.com/kamp-us/tea/blob/25e8ef0ab8107add016cba178af16db2126fe45b/packages/tea/src/internal/persistence/durable-log/answer-history.ts#L90-L166). I expect two extra entries per later checkpoint, plus roughly one per update separating the first answer from its application. If the shorter gap alone brings the count back to 13, that explanation fails. Check the actual positions returned. These numbers are not a proposed budget or a claim about latency.

[Can caught an unchecked zero-update comparison](https://github.com/kamp-us/kalfa-lab/pull/22#issuecomment-8131056051). Require all three to agree at zero at the measured point. Check the extra restart separately: a correct final answer cannot tell us that it occurred. Try skipping that restart at zero, moving an update across the boundary, duplicating a returned entry and copying the answers unchanged.
