# Can Audit record a mix while Brief waits for Notes?

Run `sh lab/flow/fom/two-routes/run` from the checkout root. The example reads [remind.fab](remind.fab). It starts a local job with `remind with { book: @mine } as today`. The file notifications are simulated. Notes, Brief, Audit and the outside listener are packed Programs with separate disk journals. No real mix or account is needed.

Try reversing the two `on` blocks. `sh lab/flow/fom/two-routes/run node evidence.mjs` plays the file and compares each receiver’s journal with the caller’s saved requests. `RAW=1` prints the private test data too.

| Step | Audit | Brief |
| --- | --- | --- |
| Disconnect Notes. Export the same mix twice. | Record both changes, without note text. | Keep both reviews pending. |
| Stop after Audit commits the second entry. Restart twice. | Look up a missing confirmation once. If already confirmed, do nothing. | Still waiting. |
| Archive note 7 in the notebook. Reconnect Notes. | No new work. | Read the current rows for each export. Both match 9, not 7. |
| Export again. | Record the third change. | A fresh review. |

The [same-path check](challenge.mjs) holds the input fixed, reverses the two handlers and repeats both interruptions. It keeps the IDs `aaa` and `aaG` from a filename collision in the single-handler trial. Hiding the second Audit completion makes the first restart send a fresh request and commit the second change again. The check rejects both the duplicate entry and, even if a cached answer masked that entry, the extra submission. It counts calls to `client` and `recover` separately from committed entries.

This experiment handles two specific destinations. A local host splits two handlers, compiles each with the existing evaluator and tracks progress by change and destination alias. The file and aliases stay fixed across restarts. The host runs ready work sequentially. This does not define scheduling in general, allow two handlers to share a destination, or cover arbitrary crashes and concurrent writers. The runner inherits the temporary tea 0.45.0 and Program recovery patches from Remind.
