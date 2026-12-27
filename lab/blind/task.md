Design one short test for Notes that could expose a mistake even if everyday use works. You choose the actions and what to check. Give the expected result of the last action only. Your test should also pass on a correct rewrite.

You start with one empty notebook. Run one to six actions in order. Each operation is a fresh request. These are the available actions and their results:

- `["save", text]` appends a note and returns `{"id":number,"text":string}` with the original text. IDs start at 7 and increase by one per successful save. They are never reused. If JavaScript `text.trim()` is empty, the result is `{"_tag":"InvalidNote"}` and nothing changes.
- `["search", text]` returns all active notes whose text contains the query as a literal, case-sensitive substring (JavaScript `includes`). It leaves the notebook unchanged.
- `["archive", id]` removes that active note and returns `null`. If it is not active, the result is `{"_tag":"NotActive","id":number}` and nothing changes.
- `["active"]` reads all active notes. Both lists return full note objects in save order, oldest first.
- `["reopen"]` closes and reopens the same notebook. Notes and the next ID survive. You can do this once, before the last action.

Use strings of at most 64 UTF-16 code units and integer IDs from 1 through 99. A refused operation does not stop the test. Return only a JSON object with two fields: `steps` (an array of action arrays) and `expect` (the exact last result as a JSON value). No code or explanation.