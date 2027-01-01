# Which `@today` did I ask about?

Follow-up: [Can one choice feed Brief and explain it to Deps?](choice.md)

```fabsh
deps --process @today
```

Caller question, not working Lab syntax. Hold the inspection after selecting a running Brief. Give the name to another Brief before the read. An outside author wants the first launch's declared links or an honest refusal, never the second launch by accident. Even if both say `book ← @mine.active`.

## Before testing

[Chief 2's identity trial](https://github.com/kamp-us/tea-fabrika/blob/20f45b88b692faf6b653f5b1ea95b8d918cddb50/lab/findings/v1/test/identity.test.ts#L74-L107) separated replacing code over a record from recreating identical contents. Read, not rerun. The [historical inspector](https://github.com/kamp-us/tea-fabrika/blob/4aa4bf94e58581d16fc408ce9f3c20c4439806e9/kalfa/os/src/InspectHost.ts#L65-L126) and a prior held `help` probe motivate the delay: looking up a name during the read can describe its new holder. Keep the delay, the two launches and a reader check. Remove the product shell, OS, ledger and finished answer. [The last Lab example](../brief/unattended.md) used two jobs but supplied their selections itself.

Prediction: an ordinary Lab Program can derive the dependency view from a read tied to the selected launch. A name alone will fail after reassignment. A snapshot taken at selection can ignore a later loss of access. Inspect the actual target of the check and the facts read, not just the final text. An authorized empty list, unavailable facts and denial must differ. An inspection must not run a notebook read.

Vary the initial holder, equal or different links, reassignment, which launch still allows the reader, and whether facts remain. Keep the same held selection across a second read, and compare a fresh selection. Try an extra lookup even when it returns a correct answer. Keep a different valid way to hold the selection at the same budget. This is a small in-memory test, not a proposed reference format, access model or runtime API.

## Before comparing arguments with a supplied read

The first held-read test passed 24 cases with a captured reader or a lookup keyed by the selected host. Both handed the author a read. Neither exercised `args`. Compare these questions, not two implemented spellings:

```fabsh
deps --process @today
deps with { process: @today }
```

Like a file handed to `grep`, the job might be the subject, not a provider. Can the author inspect a job that supplies no operations or outputs? Neither path should need cooperation from the target. Change access or lose facts after a successful read too. If both paths work, that doesn't decide which belongs in the language.

**Original result:** As predicted, the argument declaration type-checked but the packed Lab host rejected it with `Only argument-free programs in this lab`. The first comparison supplied the typed argument directly to setup inside an argument-free Program. That tested the author's code, not a launch with arguments.

## What the author writes

The [two Deps definitions](Deps.ts) share the same output code. The only difference is what the author needs to obtain the facts:

```ts
Deps.implement(() => handlers(read))
DepsAt.implement(({ args }) => handlers(read(args.process)))
```

The first read already knows its target. The second takes an argument and needs a separate function able to read a selected target. The author gets neither a Brief client nor an answer prepared for `deps`. Deps turns the launch inputs into its own list, leaving out local inputs. `Quiet`, a Program with no operations or outputs, needed no changes. The fixture held a record for it; there was no `Quiet.inspect` call.

**Both definitions now open directly.** The [instance tests](instance.test.ts) use the [Lab host](../../packages/program/src/lab.ts) for every selection, including the held and fresh reads:

```ts
open(Deps, inspect(selected.read), store())
open(DepsAt, inspectAt(lookup), store(), { process: selected.ref })
```

The fixture resolves `today` once per selection. It passes a branded launch UUID, not the display name. TypeScript rejects both omitting the fourth argument to `open(DepsAt, …)` and passing `{ process: "today" }`. The author's inferred `args.process` also rejects a bare name. Running the two invalid calls despite those errors produces schema errors at `process` before setup requests a read. With a valid reference, setup receives that selection and the output reports `missing` when the reader has no facts. Neither spelling above runs in a Lab shell.

## What happened while the read waited

Start two [Brief](../brief/Brief.ts) instances with separate journals. The fixture assigns each a reference and records how it supplied the reader. It does not derive a connection by inspecting JavaScript. Hold one Deps read, move `today` to the other instance, then release the read. Both instances remain open. Try a fresh selection, then the old selection again.

| Change | Held read | Fresh selection | Held again |
| --- | --- | --- | --- |
| Same link on both | `book ← @mine.active` | `book ← @mine.active` | original |
| Different notebook | original | `book ← @other.active` | original |
| Different role | original | `source ← @mine.active` | original |
| Different output | original | `book ← @mine.visible` | original |
| Local reader | original | `[]` | original |
| Original reader loses access | denied | original link on successor | denied |
| Successor reader loses access | original | denied | original |
| Original facts lost | missing | original link on successor | missing |

Here “original” means the original launch's link. In both routes and both assignments, the fixture observed permission checks on the original, the successor, then the original. A denied check didn't reach the facts. A missing record never became `[]`. Later reads lost and regained access separately on both targets. Inspections never ran the notebook reader. A review on each Brief afterward confirmed the two reader recorders worked.

## What changes after this review?

An independent challenge suggested making a fresh selection overwrite a held one. That failed on the second held read. Looking up the current name at read time also failed, even when all the text matched. Taking an early snapshot or resolving the name a second time failed the observation checks. Returning copies of the inputs passed all 31 cases.

The builder found two mistakes that passed the [first 27 cases](https://github.com/kamp-us/kalfa-lab/blob/51b238d6d8e3930612887e1ce61b1ec5903b53b4/lab/deps/instance.test.ts). Caching access only for the current name holder escaped because only the old holder lost access after a read. Printing `book` for every role escaped because we only changed the actor. After varying both, the cache failed all 28 held histories and the fixed label failed the four renamed cases. These are disposable mistakes, not product bugs.

The [31-case check](https://github.com/kamp-us/kalfa-lab/blob/49fcd31659705b9f5be514aac7c560bbf7dd729b/lab/deps/instance.test.ts) still accepted always printing `.active` and silently using the supplied read in both routes. Now change only the output and record which references actually reached the lookup function. The wrong output failed four cases. Bypassing the argument failed 17. Independent review also asked about multiple links. A separate synthetic input list puts a local input between two links to the same actor. Keeping only the first link or deduplicating by actor passed 35 cases and failed both new cases. Copying the inputs passed all 37. The synthetic list isn't a three-input Brief launch.

Run `sh packages/program/run` or `sh check` with Node 26 and pnpm 12. Phase 2, step 2 of 9. Keep the selected subject separate from the ability to inspect it. Drop the second name lookup. A reference is not permission. The fixture supplies a trusted in-memory record, a simulated reader check and an ordinary function. It doesn't prove actual room access, identity across restart, behavior after termination, or discovery of links by an installed third-party Program. Whether a caller should use an argument or `with` remains open.
