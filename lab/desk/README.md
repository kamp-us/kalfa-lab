# Archive a note, then undo that Archive

[Android's example](https://developer.android.com/develop/ui/views/notifications/snackbar/action) ties the action to the message. The [caller](../../examples/desk/button.ts) captures the target from its own Archive reply. It never asks which edit happened last. Typing stays inside the editor. Save takes text. There is no Undo Save.

[Prediction and scope](prediction.md) · [Handwritten implementation](manual.ts) · [Cases](desk.test.ts) · [Restart](restart.ts)

Run `sh lab/run desk` from the repo root. These tests exercise the caller and journal, not a visible notification or its accessibility. Each pending action holds the archived note. For this experiment independent actions stay usable until consumed. This is not a platform requirement.

The [earlier Desk](https://github.com/kamp-us/kalfa-lab/blob/d93185d2dd54e29b5e41460fe51ee61e9c6e2df4/lab/desk/README.md) sent typing to the shared Program. Discard that design. We also found a test setup error: giving the message a client with a fixed request ID caused the button to reuse the Archive request for Undo. That correctly produced `RequestConflict`. The overlap test now pauses the actual Archive answer write and uses independent requests for the two actions.
