# Save: can we grade a proposed caller test before buying a model turn?

Freeze before trying the controls. This is a calibration, not a discovery score. The reviewer already pointed out that [the test without an output](../../packages/program/test/contract.ts) still emits `saved`. In the [first Save search](../save/results.md) both strategies missed all three novel ID collisions. Neither result tells us how well an agent would do.

## Promise and controls

The caller gets its own reply independent of shared outputs and events. Start with [the original Notes program](../../examples/notes/Notes.ts). The writer may vary the two declarations and supply three calls with expected replies. As in [round one](../save/cases.ts), reopen before the third call. Only the test plan crosses from the worker to the grader. No code execution, prose judge or access to the controls.

- Hold the calls fixed: A saves milk, B saves milk, A repeats the first request after reopening. Expect 7, 8, 7. We predict removing the output alone misses delivery that depends on a saved event. Turning off events too should catch it. Verify the actual events and committed notes, not just the flags. Vary output and event independently to isolate the cause.
- Swap the first two successful deliveries between distinct requests. Also try replying to an old retry with the latest note. Either should fail this test. Returning a copy must pass. A single repeated request should miss both identity faults. A wrong expectation should fail on a valid version and get no credit. Bad JSON isn't a discovery. Incomplete evidence or a host error cannot count as catching a fault.
- Separately plant the event dependency in a disposable Program build. Predict the existing package and Save/Find suites pass but the new silent caller test fails. If the old checks already catch it, keep the result and withdraw the gap claim.

## Before a live comparison

First run hand-authored answers through the grader and Delegation's prompt and assessment functions offline. A guide is advice to test, not evidence. Compare ordinary instructions, a shared testing instruction, and that instruction adapted for the exact target. Same task, access and three-call budget. Two repeats in reverse order for the rehearsal. Check missing answers, changed prompts and reused sessions. Record misses and false alarms separately. The worker must not get this document, variants, scores, prior outputs or repo access.

Do not start a model here. Any live pilot needs a separate card with confirmed recipients, limits and cost. Measure valid plans, distinct detections, false alarms, unanswered runs, time, cost and corrections. Don't choose a winning prompt from this known example. Only a frozen, different, withheld fault family can support a claim about discovery.
