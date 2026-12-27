# Can the scripted receiver read the answer key?

## Prediction before trying it

The [last rehearsal](https://github.com/kamp-us/kalfa-lab/blob/3e5cd17fff6ef78616fe1adf1351ad8b7d098459/lab/eval/rehearse.mjs) sends the right prompt but puts all canned answers and assignments in one staged file. That's a transport check, not evidence of separation. The evaluator owns the promise: one receiver gets only its chosen assignment as study input. If it can also read an evaluator-only file, even a perfectly matched reply is insufficient.

Use the existing offline Squad and Kalfa Agents dispatch. Keep the batch rehearsal. For a separate macOS check, give each turn a fresh scripted process, no tools, a blank working directory and one approved input. No provider or untrusted worker code. Add file-read restrictions to the launcher's existing offline policy, not a replacement for its network or subprocess restrictions. Keep changes local to the Lab. Grade outside the receiver.

Test a readable public marker and separate existing private files representing the evaluator, answer key and another turn. A denial must be an actual permission error from inside the receiver. The parent must verify the same files exist before and after. Missing, mismatched, duplicated or stale receipts are inconclusive and fail the run. Deliberately make one synthetic private marker readable in a disposable test. Predict the verifier will reject that run, even if the reply itself is correct. A nonexistent marker must also fail. Check a repeated identical prompt in two sessions. Keep the prior lesson: verify each observation against its planned turn, not just totals.

This is an offline check of one supported local configuration, not an adversarial security test or a claim about a live model's environment. No live calls, installation, change to the shared launcher or authorization to spend.
