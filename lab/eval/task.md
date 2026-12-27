Design one executable test of the Notes caller agreement. Choose a case that could reveal a mistake even if ordinary Save tests passed. Return the test as data, not code.

```ts
const Notes = Program.make("Notes", {
  args: {},
  operations: { save: { input: Text, success: Note, error: InvalidNote } },
  events: { saved: Note },
  outputs: { active: Active },
})
const note = yield* notes.operations.save({ text: "milk" })
```

Each call gets its own reply, independent of shared outputs and events. Success means the change took effect. A missing reply doesn't mean cancellation.

The fixture starts with an empty notebook. Save takes a string. A new nonblank Save returns the original text and the next integer ID, starting at 7. Whitespace-only text returns InvalidNote and consumes no ID. The fixture can expose the active list and emit a saved event on success. Choose each setting for the whole notebook. Each request key denotes one logical call. Reusing a key with the same text returns its original result. Reusing it with different text returns RequestConflict with that key. Calls run in order. The fixture closes and reopens the same notebook immediately before the third call.

Return only one JSON object with exactly these fields:

- `events` and `outputs`: booleans.
- `calls`: exactly three pairs `[requestKey, text]`. Both elements are strings. Keys cannot be empty.
- `expect`: exactly three expected replies in call order. Each is `{"id":number,"text":string}`, `{"_tag":"InvalidNote"}` or `{"_tag":"RequestConflict","id":requestKey}`. Use actual JSON values, not type names.
