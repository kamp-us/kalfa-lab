# Does a handler need a second call?

```fab
on @files#scanned (
  -> { path: .path, change: .change, notes: .notes }
  -> @report:review
)
```

Supply synthetic notes on the event to isolate chain length from current-output reads. This control is not the final mix-feedback script. A handler must perform the calls written, whether one, two or more. [Earlier reader trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-replace/fabsh.test.ts#L22-L81) tested syntax and a separate host read (read, not rerun). The [Lab parser](https://github.com/kamp-us/kalfa-lab/blob/a236c2b10b505db9c2fd4750ed60be851739a688/lab/flow/fom/parse.ts#L72-L87) demands exactly two main calls and a handler for the first. An application needing a verifier isn't a language rule. Keep the existing Overnight requirement at the application boundary.

Prediction: an omitted, duplicated or misrouted middle call can leave the same last reply. Observe every target, input, mapping, lookup and saved request at interruption and after two reopens. Reject unchecked failures and trailing mappings before sending anything. Preserve source diagnostics. Challenge one, two and longer paths, repeat a site spelling, and compare a harmless copy. Builder and blind verifier: four tests each, 110 lines each, 12 tools per role; separate fault author. First comparison before corrections. No output access, OS startup, new syntax or new delivery policy in this trial.
