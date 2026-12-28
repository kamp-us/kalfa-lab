# Can a script tell that Brief needs a reader before it starts?

```ts
using(active) // the existing Brief author supplies a function
```

A caller wants to know whether they still have to choose a notebook. No setup, notebook read or trial launch should be needed to answer that question. The script can't rely on importing Notes or knowing that a particular Program is named Brief.

## Before testing

[Chief 2's Brief](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/replace/programs/Brief.ts) could receive rows or ask a service for them. [The shell trial](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-replace/fabsh.test.ts#L66-L81) parsed a request the chosen program couldn't take. Read, not rerun. [Reopening Notes](replacement.md) kept one Brief running because the test already knew what to supply. Drop even that knowledge from the inspector. No product imports, parser, new Program field or provider discovery.

Give a caller two ways to start [the same Brief](Brief.ts). One needs a reader. The other already has one. The same first answer must not hide which book each is reading. Change one book, repeat an earlier request, then ask again. Check reader entries before the next call.

Prediction: the four declaration maps cannot distinguish these cases. A typed TypeScript caller given the actual factory can tell whether a reader is missing, but that doesn't give a running script a role name. Counting function parameters will fail for a different valid spelling. Try carrying just the role name in ordinary data, without another field on Program. Test missing, mistyped and extra selections before touching the reader. Check which wrong choice the name alone still lets through. Compare at the same call budget. Ask an independent reviewer for a mistake and a valid alternative. Keep a negative result rather than letting a successful launch stand in for discovery.
