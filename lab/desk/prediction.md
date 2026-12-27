# Can an ordinary library undo the edit the button showed?

Start with the two-pane Desk from the [earlier field experiment](https://github.com/kamp-us/tea-fabrika/blob/d666e82e0656c83b0bdc39f9246c8027ee2e514e/lab/findings/notes-undo/probes/fields.mts) and the [typed button](https://github.com/kamp-us/tea-fabrika/blob/4ef811ff10eb8c59e3537662e80accae7afbb9aa/lab/findings/notes-undo/CALLER.md). Now use the Lab's packed Program and its actual Notes Save, Search and Archive. Keep the Save body intact. No change to State or the host. Use a byte-identical frozen copy for the parked study so its inputs cannot drift.

The last review distinguished a requested model from what the receiver actually used. Here, a button label or count of successful undos cannot establish which edit was requested or restored. Desk owns the policy. The button captures a target at render time. The handler checks it again at the point of change. A second client and the tea journal should independently expose a retargeted click.

Compare handwritten latest-edit history with a library that wraps ordinary operations. Same declaration, reversible fields, caller, budgets and tests. One writer, two clients, one notebook per case, one history slot. No Redo, keyboard shortcut, replacement policy, transport or cross-notebook identity. All snapshots are full values for this example only.

1. Save milk: note and pin 7, empty draft, edit 41. Archive 7 as edit 42 from a second client. A held Undo Save must request 41 and return Changed, without a write or event. A new Undo Archive restores note and pin but not the newer draft. A stale attempt may still have a durable answer.
2. Search, rejected Save and refused Archive must not consume the edit. Undo Save restores milk. A repeated click is Changed, not a second restoration. After reopening, a retry of the same request returns its original result. A fresh Save issues note 8, edit 42. The original button cannot undo this Save either, even though the label matches.
3. Block Undo Save if a new draft would be overwritten. Typing then erasing is a candidate behavior to discuss, not an approved rule. Keep it distinct from a refusal or retry.
4. Try an edit-agnostic receiver, a caller that reads the target again on click, and a harmless copied request. Both faults should compile but fail. Reject unbranded, wrong-kind and absent edit IDs at compile time.

Prediction: both approaches can satisfy this with no Program changes. Keep a library here only if it removes target bookkeeping from the Desk author without taking over the decision about what can be restored. Do not promote a one-example API to Program.
