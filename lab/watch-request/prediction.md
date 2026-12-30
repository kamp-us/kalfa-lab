# Can a wrapper leave out the listener?

The caller wants a rehearsal on a local listener and another watch on the project's listener. Only the inner `watch` needs `changes.watch_reviews`. Delete the wrapper's `use @changes`. Can we tell before starting anything what both calls require and which one still needs a project listener?

## Before the comparison

[The original nested experiment](https://github.com/kamp-us/tea-fabrika/blob/49430b277a8025fa4463ead066bf62b51769ff67/kalfa/program/prototype/flow-run/calls/ordinary/scope/boundary.test.mjs) compared two ways to choose a provider. All four model tests passed again. No parser or delivery. [The product checker test](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/fabsh/src/Uses.test.ts#L590-L652) counts both a wrapper declaration and a child's use. [The earlier reader trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/w-replace/fabsh.test.ts) read lines and called Notes by hand. Read both, not rerun. Take just the [scoped choice](https://github.com/kamp-us/tea-fabrika/issues/3764#issuecomment-7874428410) into the Lab. The existing packed reader already recognizes the starts and `with`. We need neither new syntax nor the product loader.

[An earlier Lab check](../flow/route.md) could pass when the host ignored the edited destination. Prediction: checking the plan and even the total number of calls can miss swapping the two deliveries. Hold both replies constant. Watch the listener that actually receives each request. Keep a shared record of work across listeners, as in the [two notebooks](../recovery/shared.test.mjs). Check the whole run before another run can hide a mistake.

- Leave the middle script unchanged and change only the operation required in the leaf. The caller should see the new requirement. A copied declaration should work too.
- Bind one call. Its sibling stays open. Swap the binding and repeat. Try equal request numbers. A local name alone must not capture either use.
- Offer pushes but not reviews. Even with a working project service, the explicit sandbox must fail. If the missing service is the project listener for the other call, neither call may start. Observe starts, opens, sends and listener entries independently.

The builder and blind verifier each get eight tests, 36 inspections and 36 runs at most. A third author supplies deliberate faults and a harmless alternative without seeing either suite. Freeze the submissions before comparing. Count misses and unexpected errors separately. Record follow-ups apart from the first scores. This checks the Lab study, not installed services, access, recovery or general schema compatibility.
