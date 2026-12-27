# Can a caller tell which note its Save created?

These are historical comparisons, not the Program implementation. Keep the tests for which caller got which saved answer. The patched runtime and the live callback are experiments, not a migration plan.

[Latest: Notes on the packed candidate](packed/README.md). Run `sh experiments/notes-save/packed/run` to compare the original import with a private build, including recovery after six storage failures. The first comparisons below remain reproducible.

Saving `milk`, then a blank note, then `milk` again produced exactly the same public lists as saving `milk` twice. The draft caller got three answers, including `InvalidNote` for the blank note.

[Follow-up: two callers and a failed write](ownership/README.md). The first adapter lost both successful replies when the shared list went away. A private runtime patch delivered both, but a journal failure still left a caller waiting.

Start with [the proposed API](#first-change-to-review) and [the Save function](notes.ts). Compare [the draft caller](draft.ts) with [the product caller](public.ts). The [product binding](product.ts) and [journal check](observe.ts) show where the answers went. [Run the comparison](#reproduce).

Dec 26, 2026. One empty notebook. No outside work, transport or restart. Do not infer replies from the shared list or the saved event.

## Prediction before execution

Source inspection: [input handlers return void](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program/src/internal/implementation.ts#L34-L54), and [the callable stream keeps only shown outputs](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program/src/Program.ts#L271-L292). Expect the proposed declaration and returning handler to fail separately. Adapt the declaration and drop the return explicitly, not by a type cast. Run the pinned product build as-is. Inspect a separate source run using the product's test observer and journal, not a substitute reply path.

Send `milk`, spaces, `milk` again. Require two saves, IDs 7 and 8 in order, two saved events and no changes for the middle attempt. A caller should get note 7, `InvalidNote`, note 8. I expect the prototype to do this and the public product stream to yield only two active lists. Internally I expect two successes with a refusal between them. If the product already offers per-input replies through this path, keep it. If only the public observation is missing, locate what is actually recorded before recommending a runtime change. Fail on missing observations. No conclusion about every Kalfa interface or the installed room.

## Follow-up prediction

The first type check rejected the expected-error comment, not the returning handler. Running it directly gave the same visible lists. Add a negative control that changes only the returned ID to 999. Record the actual return inside a test wrapper. This should make the draft caller check fail while leaving both public product lists unchanged. Copying the note unchanged should pass.

## Result

The declaration failed as expected. **The prediction about the handler was wrong.** After adapting the declaration to `inputs`, `startup` and `needs`, the unchanged Save function compiled. No `asVoid`, cast or adapter around the return. Removing the three expected-error comments separately gave TS2769 on `Program.make` and TS2322 on the two deliberate string assignments to the inferred success and error types. The handler still had the right types. The caller couldn't get its result.

| Attempt | Draft caller | Public product stream | Separate internal run |
|---|---|---|---|
| Save milk | note 7 | active [7] | shown [7], wrote 7 and emitted saved 7 |
| Save spaces | InvalidNote | nothing | refused InvalidNote, journal error `dropped`, no writes or events |
| Save milk again | note 8 | active [7, 8] | shown [7, 8], wrote 8 and emitted saved 8 |

The public build gave identical outputs with the middle call removed. Blank alone yielded an empty stream. Changing only both successful return IDs to 999 left those lists unchanged. A test wrapper confirmed the function returned 999 twice. The draft caller check caught that change despite the correct lists and events. A copy of the correct reply passed. The existing larger tea-backed draft and a second reader agreed with the smaller draft. This tests a real local Program run, not a deployed client or an assertion that every Kalfa interface loses failures.

[runStep](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program/src/internal/step.ts#L383-L405) runs the body, then takes buffered writes, events, timers and finish instead of its return value. The [internal observer](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program/src/internal/Labelled.test-support.ts#L10-L29) sees refusals tied to a delivery. All three IDs matched the journal. Initially the log reader found zero endings because it looked at `msg` rather than `record.msg`. The assertion failed, and after fixing the reader all three matched. The [normal typed failure path](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program/src/internal/process.ts#L434-L457) does not keep the full error for this run. Other paths include [view refusals](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program/GLOSSARY.md#L506-L523) and [provider contracts](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program/src/internal/declaration.ts#L26-L42). Neither is a return value for this input handler.

## First change to review

Keep the existing output stream. Add an opt-in operation declaration and caller. Agree on the author-facing contract before implementing. Use the existing four-map draft, not the test's `makeSave` adapter:

```ts
operations: { save: { input: Text, success: Note, error: InvalidNote } }
```

```ts
const save = Effect.fn(function* ({ text }: typeof Text.Type) {
  const note = yield* insert(text)
  yield* emit("saved", note)
  return note
})

const note = yield* notes.operations.save({ text: "milk" })
```

Each call should get its own success after commit or its own typed failure. A caller must not infer success from the last active note or a shared event. Host failures remain distinct. The [two-caller check](ownership/ownership.ts) holds the replies, delivers them in reverse order and deliberately exchanges two IDs to show why this matters. Durability after a lost reply is not established. No new Program-to-Program calling mechanism, approval of names or product edits implied.

## Reproduce

From the repo root, with `gh` signed in, network access, Node 26.13.0 and pnpm 12.26.0:

```sh
sh experiments/notes-save/run
```

A passing run ends with `Save comparison reproduced. Public operation replies still missing.` Add `--ownership` to also replay the two-caller trials, the missing-output case and the journal failure. This needs `patch` and changes only the disposable copy.

The runner uses the [fixtures](fixtures/) for the draft, including the larger Notes example and its second reader. The tea patch preserves the original test environment. This experiment does not exercise its restart behavior.

The runner downloads the [pinned source archive](https://github.com/kamp-us/tea-fabrika/tree/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/program) to a disposable folder, uses frozen installs and builds the unmodified package before adding any probes. It does not use a local product checkout. The comparison passes when the *gap* is reproduced. It is not the acceptance test for the fix. Draft: Effect 4.2.2, locally patched tea 0.44.0, TypeScript 7.1.2. Product: its own locked Effect 4.2.1, tea 0.40.1 and TypeScript 7.0.2. No library-version attribution. First comparison took about four minutes to the public trace, six through clean replay. Separately, 14 existing tests in Declaration, Declaration.types and Events passed on the pinned snapshot. No full CI, remote runner or room test.
