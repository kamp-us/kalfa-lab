# Can the file choose the fields that reach `flag`, even after restart?

Before the trial, on `47d2370`. [The previous Overnight test](../overnight.test.mjs#L84-L95) recovered a refusal but Repair had to include the original comment. [The runner](../flow.ts#L94-L105) forwarded the entire error. Its three recorded replay tests passed. [The earlier fabsh trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-replace/fabsh.test.ts#L22-L81) classified lines, then tested a separate call by hand (read, not rerun). A legal line isn't evidence of delivery. [Can's earlier observation](https://github.com/kamp-us/kalfa-lab/pull/55#issuecomment-8207552127) showed that loading a file needn't mean following it. [Watch](../../watch-request/README.md) then missed the same mistake on a second checking path. Try this time to fool both fresh and recovered delivery.

```fab
on @pr#commented (
  $comment -> @repair:propose
           -> @verifier:verify
  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)
```

In this comparison Repair refuses with a reason, not the original comment. The file combines the two. Keep the existing direct route working. Change just `id` to `revision` in a separate job: both are nonempty strings, so a type check alone won't tell if the runner ignored the change. In a chain that names a successful reply, referring to it on the refusal path must fail before any child starts. Check the failed read, not just a parser error.

Prediction: even a correct flag will conceal a second evaluation after a lost answer. The check needs to observe field evaluation separately from sends, lookups and what the receiver accepted. Change each field independently, including a repeat after a different comment. Interrupt before and after saving the mapped request. Before saving, reconstruct from that event and its own refusal. After saving, use the saved input with its request ID and recipient. Silence doesn't authorize sending again. A crash between saving and sending can still leave the request pending.

Compare two frozen suites independently written against the same contract. Each gets at most 250 nonblank test lines, 60 compiler calls and 60 runner entries per subject. No access to the other suite until freeze. A third author designs faults and a valid alternative separately. Run the same controls at the same budget. Count detections, original misses and false alarms separately. A broken harness, missing evidence or exceeded budget earns no credit. Keep follow-ups distinct. Then check actual process exits with the packed Programs. Local recorded input, no network service, live PR actions or paid work in the example. No general compiler, provider replacement or package API decision.
