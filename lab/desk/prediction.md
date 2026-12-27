# Can a Notes author offer Undo for a particular Archive?

[Android's example](https://developer.android.com/develop/ui/views/notifications/snackbar/action) offers an Undo action on an “email archived” message. Activating it restores that email. [GNOME's guidance](https://developer.gnome.org/hig/patterns/feedback/toasts.html) ties the action to its message. Translate that to a note: when Undo is offered for an Archive, it must refer to that Archive. Neither source defines a collaboration policy, a distributed protocol or a retention period. This is an interaction test below the screen. It cannot verify keyboard operation, announcements, focus or timing.

**Author decision from Umut:** input edits stay local. Only submitted actions can enter shared history. The [first experiment](https://github.com/kamp-us/kalfa-lab/blob/d93185d2dd54e29b5e41460fe51ee61e9c6e2df4/lab/desk/README.md) tested an invented Undo Save on a shared draft. Discard that design. Use Notes' existing text input. No Undo Create, new Program operation for typing, or shared draft. A search or rejected Archive does not create an undoable action.

**Candidate policy, not a platform rule:** two different archived notes can be restored independently while both actions are available. A used action cannot reverse a later Archive of the same note. We could instead refuse any older action. Never substitute a different one. Use one notebook, two clients and the existing serialized host. Treat each request as authorized within that notebook. No permissions, multiple writers, UI lifetime, expiry, Redo or general history stack in this comparison.

## What would disprove it?

The earlier check ran the old button but missed a broken new button. Change the order of the clicks and the identity of the note, not just the label. Check both buttons, each reply, the second reader's list and per-request journal events. Also check calls during local typing, not just the absence of a history entry.

1. Type into two editors, erase and retype. Expect no journal work until Save sends text. An Archive must leave both local drafts alone. A later Save stays present after Undo. Check order, original IDs and next issued ID.
2. Hold Archive 7 in progress and submit Archive 8. Give both notes identical text. Restore in both orders on separate notebooks. After the first click only the intended note returns. Expect exactly one event per successful change and none on refusal.
3. Two callers try the same action. Exactly one restoration wins. Archive that note again, then try the old action with a fresh request. The second Archive must remain reversible. Retry the original request ID after a later action: expect its saved reply, not a fresh change.
4. Exit a child process after the Undo answer reaches disk but before the client sees it. Recover from the file journal in a new process. Expect one restoration, one applied answer and no work on retry. No claim about power loss or external side effects.
5. Plant a latest-only substitution, a wrong target for a repeated Archive, and an event attached to the wrong action. Allow a copied target. A check that sees only the final fully restored list must not be enough.

Build handwritten history first. Then use the same public declaration, button, handlers, tests and packed Program with a small library. Predict both pass without changing Program or State. Compare how much bookkeeping disappears from the author's code against the cost of maintaining the library. Keep the simple version if the extra abstraction buys nothing. Freeze the study's existing Notes bytes rather than moving its reference with the live example.

## Follow-up before the error-class change

Umut caught a missed author convention: domain errors should be constructed with `new`. The earlier checks proved the JSON shape, not the caller’s error class. Predict that returning the saved JSON directly will preserve `_tag` and `id` but lose the class. Check a blank Save, a missing Archive with an ID and an unavailable Undo on new requests and after a process restart. Compare the stored payloads independently. A second valid way to yield the same error should still work.
