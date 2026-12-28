# Did Undo work? Is the note still visible?

[Notes author](../../examples/notes/whole/Notes.ts) · [Typed caller](../../examples/notes/whole/caller.ts) · [Type checks](types.ts) · [First prediction](prediction.md) · [What if the Archive reply never reached me?](lost.md) · [Switch notebooks before clicking Undo](switch.md) · [Close and reopen the original notebook](lifetime.md) · [Close during Undo](midwrite.md)

**Yes, Undo worked. No, the note is no longer visible.** The same note was archived again. A caller recovering the old request needs both answers.

```ts
const restored = yield* book.operations.undoArchive(target)
const active = yield* book.outputs.active
return { restored, active }
```

`restored` is the answer to that particular request. `active` is a separate read, not an atomic snapshot with the operation. The caller gets its type from `Program.Client<typeof Notes>`. Only [the test host setup](attempt.ts) handles request IDs, files and process exits. Use a fresh client request for a new action. In this example `host.client("undo")` fixes the ID for just one operation and its retries on this same notebook. Never reuse that client for unrelated operations.

[Write a refusal law once](laws.md) and check it against live calls and recordings. [Author code](Notes.laws.ts) uses test-only helpers, not a change to Notes.

## What the author writes

The four maps describe the public contract. [The theme reader](../../examples/notes/whole/Theme.ts) checks current permission before one repeatable Tool read during creation. The author supplies a default for `NoTheme`, not for `ReadDenied`. The host provides the reader services. The Tool import still comes from `@kalfa/program/lab`.

Save returns the note, emits `saved` and updates `active`. Search returns matches only to the caller. Like [Desk](../../examples/desk/Desk.ts), this app uses the existing [Undo library](../../examples/desk/Undo.ts) to remember an Archive and return a target. This is not a change to [standalone Archive](../../examples/notes/find/Notes.ts), which still returns void. A note ID is not the branded edit ID. The client can't reach the private state or ask for the latest Undo.

## Follow note 7

Run `sh packages/program/run` from the Lab root. It packs Program and removes the build sources before compiling and executing these files. `sh check` includes this run. `sh experiments/tea-candidate/run --program` runs the same example on a separate candidate build. No second Tool is needed.

| Action | Reply | Active IDs |
| --- | --- | --- |
| Submit a blank note | `InvalidNote` | none |
| Save `Check cart.ts` twice, request IDs `007` and `7` | Notes 7 and 8 | 7, 8 |
| Search `cart.ts` | 7, 8 | 7, 8 |
| Archive 7 | Edit 41 | 8 |
| Try to archive 7 again while 8 has the same text | `NotActive` for 7 | 8 |
| Save `Check login.ts` | Note 9 | 8, 9 |
| Undo 41 | Note 7 | 7, 8, 9 |
| Archive 7 again | Edit 42 | 8, 9 |
| Restart and retry the original Undo | Note 7 | 8, 9 |
| Retry the earlier Search | 7, 8 | 8, 9 |
| Submit a new Search | 8 | 8, 9 |
| Make a new attempt to Undo 41 | `Unavailable` | 8, 9 |
| Undo 42 | Note 7 | 7, 8, 9 |

The second history chooses note 8 instead. Each uses five fresh processes. Stop after the Tool answer lands, delete the file and deny permission, then grant permission and edit. Restart to retry and finish. Reopen and retry all three refusals. The old Archive request still returns `NotActive` even though that note is active again. One history saves `dark`. The other saves a `NoTheme` failure for an unrecognized value and displays `light`. Neither retains the raw marker. The [parent](whole.test.ts) checks the original journal before client use, exact replies, events, application and confirmation, and unchanged records after retries. Search is private from other clients, not from the journal.

## Roadmap · 4 of 4: author and client review

This is the integrated Lab example for review. It uses the existing single-writer, one-read host. It does not migrate a notebook from the other examples, install Notes in a room, add transports or approve a public Tool API. Multiple reads remain candidate experiments. The next decision is whether this is the author and client code we want to keep.

## What changes after this review?

I read [Chief 2's earlier client](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/study/notes/client/run.ts#L26-L59), not a rerun. It separates the first reply, a resend, a read and events. Here we check a typed caller against expected values, not only its previous replies. This also catches a wrong list invented by the client when the journal is correct.

Apply one patch per disposable copy, for example `git apply lab/whole/trust.patch`, then run `sh packages/program/run`. All five variants compiled. [Choosing the first matching label](first-match.patch) passed for note 7 but failed for 8. [Putting a retried success back into the current list](trust.patch) failed both. [Reading before checking permission](wrong-theme.patch) missed the first required check before the read. [Copying the active list](copy.patch) passed both. These are deliberate controls, not blind evaluation scores.

**We repeated a mistake.** Independent review flagged the same missing observation as in [the preference trial](../../experiments/remember-preview/README.md). [The first revision](https://github.com/kamp-us/kalfa-lab/commit/d65374a950c1064536ef10d09d129f6b27a67ce9) checked the file reader but not the Tool returning a saved result. I reproduced it: [consume the saved answer only on denial](early.patch) and both tests still passed. Now an Effect span around the private Tool lets the test observe the actual return or typed failure independently of the file call. Both histories reject that early return. This checks the instrumented path, not arbitrary code that skips it.

The reviewer also asked for the unsuccessful second Archive and direct checks of inferred failures. The revised histories check each refusal's class fresh and on replay. Keep these tests with the packed example. An independent rerun against the packed Program rejected a Search returning every note and accepted `indexOf(text) >= 0`. Only a fresh Search after saving `Check login.ts` exposed the unrelated result. The original Search and its retry looked right.

Next challenge: lose the reply to Archive before the caller learns the edit ID. Recover the original target after another Archive, then use it. Only the first note should come back. Check for duplicate journal entries and independently count Archive handler invocations. A second execution need not leave another entry. That differs from this retry, where the caller already has the target.
