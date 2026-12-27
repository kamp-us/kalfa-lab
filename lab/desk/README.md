# Archive a note, then undo that Archive

[Android's example](https://developer.android.com/develop/ui/views/notifications/snackbar/action) offers Undo on an “email archived” message. That button restores that email. [GNOME](https://developer.gnome.org/hig/patterns/feedback/toasts.html) also ties the action to its message. The [Desk caller](../../examples/desk/button.ts) captures the target in the reply to Archive. It never asks which edit happened last.

```ts
archive: (id: number) => Effect.map(desk.operations.archive({ id }), target => ({
  message: "Note archived",
  label: "Undo",
  run: desk.operations.undoArchive(target),
}))
```

The example is below the screen. It checks requests, replies and what readers see, not a rendered notification, its timing, focus or accessibility. Editing belongs to each editor. Only submitting sends text to Notes. The [earlier Desk](https://github.com/kamp-us/kalfa-lab/blob/d93185d2dd54e29b5e41460fe51ee61e9c6e2df4/lab/desk/README.md) sent typing to the shared Program and invented Undo Save. We dropped both.

## The test that separates two designs

Two people each archive a different note named `milk`. The submission of Archive 8 starts while the journal is holding Archive 7's answer. The host still has one writer.

| Step | First person's action | Second person's action | Active note IDs |
| --- | --- | --- | --- |
| Both notes saved | | | 7, 8 |
| Both archived | Receives action 41 | Receives action 42 | None |
| Click the older message | Undo 41 restores 7 | | 7 |
| Click the newer message | | Undo 42 restores 8 | 7, 8 |

Repeat on a fresh notebook in the opposite click order. This time the first click restores **8**. The two final lists are identical. A broken version that always picks the latest action passed the newer-first example. The older-first example caught it.

**Candidate Desk policy:** both actions remain usable independently until consumed. Neither guideline requires that lifetime. Refusing an older action is a different possible policy. Undoing the wrong note is never an acceptable substitute. There is no keyboard Undo, Redo or general-purpose stack here.

## What changed for the author?

The [handwritten version](manual.ts) assigns an edit number, pairs it with the archived note, looks it up and removes it. In the [library version](../../examples/desk/Desk.ts) the author selects what to record and how to restore it:

```ts
archive: archives.record(book.archiveNote)
```

```ts
const note = yield* archives.take(target)
yield* book.restoreNote(note)
yield* env.emit("restored", note)
return note
```

[Notes](../../examples/notes/find/Notes.ts) supplies both functions to the enclosing author, not clients. Its existing public Archive still returns void. Desk's Archive returns a target. Search is unchanged. Save now yields `new InvalidNote()` for a blank submission. IDs increase in save order here, so Notes puts one row back by ID instead of restoring a snapshot that could erase a later Save. The [parked study](../blind/README.md) uses [Notes.fixture.ts](../blind/Notes.fixture.ts), a frozen copy with the older error syntax.

The [library](../../examples/desk/Undo.ts) removes bookkeeping from Desk, but adds more code overall for one consumer. It doesn't know what a note is. Program already stages writes and events together. A forced failure after consuming an action and staging the restoration leaves the action usable after reopen. No changes to State, the runtime or tea. Keep the plain example and the comparison. Don't add a public Program API on this evidence.

## What did we measure?

[Prediction](prediction.md) · [Calls and journal checks](desk.test.ts) · [Exit and recovery](restart.ts)

Both versions passed the same eight cases each. Two editors could type and erase without changing the journal. A later Save survived Undo, and neither editor lost its draft. We checked both click orders, a forced refusal, two competing clicks and a process exit with a file journal. One of two distinct requests for the same action succeeded. After a later Archive of that same note, the old button could not restore it. Retrying the original successful request still returned its saved answer, not a fresh change. The other request recovered its original refusal. Retrying either added no journal work.

The crash check exits after the Undo answer reaches the file journal, before the client receives it. A fresh process sees the note before retry. We counted one applied Undo answer and one restoration event in the journal. This is not a power-loss or event-delivery guarantee. The first overlap setup accidentally reused the same fixed request ID for Archive and Undo. That correctly returned `RequestConflict`. The test now pauses the specific answer write without conflating the two requests.

## Replay

Run `sh lab/run desk` or `sh check` from the repo root. Each check builds a packed consumer. In separate disposable copies, apply one patch at a time with `git apply --unidiff-zero lab/desk/latest.patch` before running the Desk tests.

Independent review pointed out two gaps. We typed a new draft after Archive, masking a possible accidental clear. We also always archived the first active row. Clearing the initiating editor and keeping the wrong archived row both passed the original 12 checks. Now the caller types first and checks both drafts immediately after Archive. A separate test archives `bread` between `milk` and `tea`, then checks the restored reply, list, Search and event.

## What changes after this review?

Umut caught me inventing an interaction. Start from a source and name what it leaves open. The reviewer caught two ways I could see a correct ending and miss a wrong action. Before review, vary the target and check the result before another action can hide it.

I tried that on a different case: archive 7 twice while 8 remains active. I deliberately made a missing ID fall back to the first active note. The [earlier Desk checks](https://github.com/kamp-us/kalfa-lab/blob/0a4e056fb6d8e6c4573be2822ee35bcde07a4e5d/lab/desk/desk.test.ts) passed 14/14. The separate Notes checks already rejected the mistake. Desk now checks that the second caller gets `NotActive` instead of an Undo button, keeps the draft and sees 8 still active. The original button still restores 7. Both Desk versions now catch the fault. Searching from the end instead of the start passed 16/16 because note IDs are unique.

Umut also caught me copying `TaggedStruct` from an older fixture rather than checking the agreed author syntax. Before review, compare the constructor in the handler and the error that reaches a caller after restart. `InvalidNote`, `NotActive` and `Unavailable` are now `Schema.TaggedError` classes. The journal still stores plain tags and fields. [A fresh process](restart.ts) retries all three refusals and checks the actual classes, the missing note ID and the unchanged journal. Returning plain JSON on retry passed the earlier 16 checks, when plain objects were expected. Under the class convention it fails four. Explicit `Effect.fail(new Unavailable())` is also valid, though a generator can just `return yield* new Unavailable()`.

Next: create A, lose the reply, create B using the same input, then retry A. Check which notebook each caller gets and count creations after each request. Record before review whether this catches a return-the-latest mistake. This has not been run as part of Desk.

| Change | Failures out of 16 | Observation |
| --- | ---: | --- |
| [Take the latest entry](latest.patch) | 2 | The older message restores the wrong note. |
| [Fall back only when a target is gone](stale.patch) | 1 | An old click reverses a later Archive of the same note. |
| [Always send edit 41](reuse.patch) | 6 | The second button fails, even when the note ID is the same. |
| [Clear a local draft on Archive](clear-draft.patch) | 2 | The initiating editor lost unsubmitted text. |
| [Keep the first row, delete the requested one](first-row.patch) | 2 | The middle-note test got milk instead of bread. |
| [Attribute every restoration to note 7](event.patch) | 3 | Replies and lists look right. The journal names the wrong note. |
| [Archive the first note if the target is absent](missing.patch) | 2 | The caller got a new Undo for a refused action. |
| [Return plain JSON on a refused retry](plain-retry.patch) | 4 | The tag survives but the caller loses the error class. |
| [Copy the target](copy.patch) | 0 | The same data works without object identity. |

Removing the five expected compiler errors rejected a shared typing operation, missing Save input, a bare number, an unrelated edit and an absent target. A branded number is not authorization. These are trusted clients in one notebook. The examples retain unconsumed entries indefinitely and scan an array. No expiry, storage bound, migration between versions, remote clients, permissions or cross-notebook claim.
