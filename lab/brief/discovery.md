# Can a script tell that Brief needs a reader before it starts?

```ts
using(active) // the caller supplies an Effect that reads rows
```

A caller wants to know whether they still have to choose a notebook. No setup, notebook read or trial launch should be needed to answer that question. The script can't rely on importing Notes or knowing that a particular Program is named Brief.

## Before testing

[Chief 2's Brief](https://github.com/kamp-us/tea-fabrika/blob/a8245ff7c158434e0fd87fc88a4fd9c48e090c91/lab/findings/replace/programs/Brief.ts) could receive rows or ask a service for them. [The shell trial](https://github.com/kamp-us/tea-fabrika/blob/ffb040e7edad1fc1f4fb86f799b676edd609fce9/lab/findings/v1/w-replace/fabsh.test.ts#L66-L81) parsed a request the chosen program couldn't take. Read, not rerun. [Reopening Notes](replacement.md) kept one Brief running because the test already knew what to supply. Drop even that knowledge from the inspector. No product imports, parser, new Program field or provider discovery.

Give a caller two ways to start [the same Brief](Brief.ts). One needs a reader. The other already has one. The same first answer must not hide which book each is reading. Change one book, repeat an earlier request, then ask again. Check reader entries before the next call.

Prediction: the four declaration maps cannot distinguish these cases. A typed TypeScript caller given the actual factory can tell whether a reader is missing, but that doesn't give a running script a role name. Counting function parameters will fail for a different valid spelling. Try carrying just the role name in ordinary data, without another field on Program. Test missing, mistyped and extra selections before touching the reader. Check which wrong choice the name alone still lets through. Compare at the same call budget. Ask an independent reviewer for a mistake and a valid alternative. Keep a negative result rather than letting a successful launch stand in for discovery.

## What survives the cut?

```ts
const choose = using
const supplied = () => using(local)
```

Both return implementations of the **same** [Brief](Brief.ts). A caller with just that Program definition sees the same object twice. There's no answer in the four maps to “do I still have to choose?” It depends on what the person assembling this launch has already supplied.

A TypeScript caller with the function can do better. `choose()` without an argument fails to compile. So does `choose(theme)` when the output is a string. The required argument is a reader. Its parameter name isn't a stable role for a script to address.

```ts
const forwarded = (...args: [Reader]) => using(...args)
```

This valid rewrite still requires exactly one reader. At runtime `forwarded.length` is zero, just like `supplied.length`. Counting JavaScript parameters gets the wrong answer.

## One extra fact for a running caller

The [test](discovery.test.ts) tries an ordinary value next to the function. For this one known kind of reader, the value is a name when the caller must supply it, or `null` when it is already supplied. No change to Program, Brief or Notes. This is a comparison, not a proposed library interface.

- The name distinguishes `book` from `source` even when both would give the same rows. The check refuses missing, wrong, additional or duplicate choices. An already supplied reader accepts no choice. This assumes the candidate is already a typed `Reader`. A name cannot validate an unknown output.
- The [first check](https://github.com/kamp-us/kalfa-lab/blob/727542c65368293c0fd7f6361c8c38d26d90fd4e/lab/brief/discovery.test.ts#L44-L60) tested names but then passed the reader by hand. That could hide a broken handoff. Now the test launches only through the function returned by the check.
- An independent reviewer pointed out that a trial call to `using` doesn't read anything. The deliberate trial constructed an implementation early. Zero reads, one factory call. Check both before launching.
- An implementation can accept the named choice and ignore it. Both books first report `[7]`. Delete 7 in the selected book. Repeating the same request still returns `[7]` without a read. The next fresh request should return `[]`. The broken version still reports `[7]`. Recording reader visits caught it on the very first request, before the reports differed.

Run `sh packages/program/run` with Node 26 and pnpm 12. Four versions times two names, two launches and six requests per case. The compiler checks the refused calls without running them. Green controls reproduce the stated misses and detections. The readers are local Effects, not installed providers. No script parser ran.

## What changes after this review?

Phase 2, step 2 of 9. Keep the undecided and already supplied launches side by side. Drop parameter counting and trial construction. In this example, a caller needs to know what's still missing at launch, not everything the Program might use internally. Next question: how little must the author say to distinguish a suitable output from another with the same name?
