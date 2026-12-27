# Two buttons say Undo Save. Which Save?

A draft says `milk`. Save clears the draft, creates note 7, pins it and offers **Undo Save** for edit 41. Keep that button. Now undo the Save from a second client and save the restored text again. The next button also says **Undo Save**, but it means edit 42 and note 8. Clicking the first button must leave note 8 alone.

[Prediction](prediction.md) · [Desk](../../examples/desk/Desk.ts) · [Button](../../examples/desk/button.ts) · [Tests](desk.test.ts)

## The caller keeps the edit

```ts
Ready: ({ of, edit }) => ({
  label: `Undo ${of}`,
  run: desk.operations.undoNotes({ edit }),
})
```

The button builds the Effect when rendered. Each run on an ordinary client starts a fresh request for **the same edit**. An edit number is not a request ID. In the test, one client sends request `undo-41` and another clicks its held button twice. All three target 41. The first succeeds. The others get `Changed`, with no state writes or events. After reopening, retrying the original request returns its original `Undone` and adds nothing to the journal.

A second example starts with the same Save. Another client archives note 7 as edit 42. The old button gets `Changed`. A new Undo Archive restores the note and pin without touching a newer draft. The reader sees the restored list in original order. The journal records which edit was requested and which Undo emitted an event. A fresh stale click still has a durable answer, unlike the older prototype's count of state-changing commits.

## Who decides what to restore?

[Notes](../../examples/notes/find/Notes.ts) still owns its note IDs. Its ordinary setup now also returns `restoreRows` for the enclosing author. The operation list does not include it. Desk calls the setup function once, not a second running Program. Save, Search and Archive are the existing functions. Desk adds pins, draft and a rule for which fields each edit can restore. A failed operation rolls back in Program. Reversing a successful operation must *not* roll back an issued ID.

The [handwritten comparison](manual.ts) allocates edit numbers, stores an entry after each successful operation, builds the next choice, checks the target and consumes it. The [ordinary library](../../examples/desk/Undo.ts) moves those responsibilities out of the author code. The shared Desk rules still have to say what to capture, when to block, and how to restore.

```ts
save: edits.record("Save", operations.save),
archive: edits.record("Archive", operations.archive),
```

Both approaches passed the same five scenarios each. The library adds code overall for a single consumer. Keep it as an example, not a new Program API. It wraps only operations the author selects. It does not infer which state is safe to reverse. Note IDs and edit IDs advance independently. The two histories use different private storage paths. Do not switch implementations on a running notebook.

**Open choice:** while the draft contains `x`, the old Save button returns `Blocked` and cannot overwrite the draft. Type `x`, erase it, then click: both candidates returned `Undone` and restored `milk`. That compares current contents. A rule that remembers intervening typing would make a different choice. This is about an explicit button, not keyboard Undo. The tests check the data matches the reply without choosing that policy for the user.

## Replay

Run `sh lab/run desk` from the repo root, or `sh check` for the combined checks. In separate disposable copies, apply one patch at a time with `git apply --unidiff-zero lab/desk/stale-click.patch` before running the Desk tests.

| Planted change | What broke |
| --- | --- |
| [Read the target again on click](stale-click.patch) | Both implementations undid a later edit. |
| [Ignore the target in the library](stale-handler.patch) | The library accepted an old button. |
| [Ignore mismatches only when the latest edit is Save](ignore-new-save.patch) | The Archive example passed. Both same-label cases caught it. |
| [Copy the request](copied.patch) | Nothing. All ten passed. |

The first eight checks caught a stale click but never ran the second same-label button. Independent review exposed that gap. Save milk, then bread. Run the old button, then the new one. The second must put bread back in the draft and leave milk and pin 7 alone. Always sending edit 41 for Save and always clearing rows on Undo Save both passed the old checks. Both now fail. Two more changes slipped through: moving an Undo event to the earlier draft change, and replaying a blocked result after erasing text without asking Desk again. Checking events per operation and both applied attempts caught them. Each of the four changes failed two of ten tests.

Two other disposable changes reused note 7 or reversed restored rows. Both failed. Removing the four expected compiler errors rejected a bare number, a Draft edit, an absent edit and a client request to restore rows. Brands keep TypeScript callers honest, not untrusted wire data. The first library draft used a schema type that did not guarantee a service-free codec, and the manual comparison needed an explicit `Program.Setup` type for declaration output. Both now typecheck against the packed package.

These are real operations with a fenced tea memory journal, a serialized writer and separate clients. Reopen means a new host over the same journal, not a process crash. No screen, network, Redo, cross-notebook identity or concurrent writers. Full snapshots copy all rows and pins. No storage-cost claim. The [parked study](../blind/README.md) keeps an exact copy of its original Notes file under its existing digest. Only the evolving author example gains the restore function.
