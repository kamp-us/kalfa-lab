# Which notebook gets a Save that was waiting?

The project changes `@notes` from C to D. An agent has already asked to save a thought about `cart.ts`. That request waits while someone changes the name. Can the agent and a person both save to D now, without sending the earlier thought there too?

Run `sh packages/program/run --names` from the root with Node 26 and pnpm 12. The runner packs Program, removes its build directory, checks TypeScript and runs the examples and comparison. `sh check` includes the examples but not the deliberately broken versions.

## The smallest author decision

[Flow](Flow.ts) is an ordinary Lab Program with two operations. `bind` stores a nonempty notebook ID under one of two local names. An empty string gets `NotAccepted` before the write. It cannot clear a binding. This checks the shape of the address, not whether the notebook exists. `prepare` uses the state of the flow that got the call:

```ts
return { ...input, notebook: yield* bindings[input.name].get }
```

The input names the actor, the requested name, a nonempty request ID and the text. The text can be empty when preparing a request. The result keeps that input and adds the selected notebook, or `null` for an unbound name. The caller won't send an unbound request. There's no search through other flows. The [caller](subject.mjs) holds that result and sends to the notebook ID. It doesn't consult today's name at delivery.

This is TypeScript, not new shell syntax. Each of four flows has its own journal. Three are personal flows, including two different ways of representing Ada. The fourth serves the project. Four more journals belong to separate instances of [Notes](../../examples/notes/whole/Notes.ts). The same person can switch personal flows and still be Ada. Switching back doesn't copy names from one to the other.

## Two runs of the same example

[Run it with Scout, then Noor](recipients.test.mjs). Scout is an agent identity, Noor a second person. In each run the project chooses C. Ada's personal `notes` is A and Noor's is B.

1. The project prepares `held` for Scout or Noor. No notebook has received it.
2. The fixture changes the project's name to D. Close all hosts and reopen them over their original journals.
3. Prepare `fresh` for the same actor and `ada` for Ada through the project. Prepare `private` through Ada's own flow.
4. Release `fresh` **before** `held`, then `ada` and `private`. Reopen again.

| Receiving notebook | Request IDs in its journal | Notes returned |
| --- | --- | --- |
| A | `private` | 7 |
| B | none | none |
| C | `held` | 7 |
| D | `fresh`, `ada` | 7, 8 |

Every note has the same text. An independent reviewer swapped C and D at delivery. The first two replies still both said `7, Check cart.ts`. The journal check failed: C had `fresh`, D had `held`.

The [observer](observe.mjs) reads all eight stores directly. It uses [History](../history/history.ts) to match calls to applied answers. The [TypeScript law](Save.laws.ts) starts with the original addresses and the caller's complete plan. For each action it compares the entire ordered list of preparations in every flow and Saves in every notebook, live and on JSON replay. A held or unbound ID must be absent from every notebook. A complete recording with an extra Save fails. A missing journal or address is inconclusive. A changed address fails. This check assumes isolated stores and no unrelated traffic.

## What changed during the experiment

[Prediction and earlier evidence](prediction.md). Before building the shared case we tried selecting by person with stand-in recipients. Moving Ada's entry changed nothing for Noor. Even with both entries initially pointing at A, Noor's next Save still went to A. That brief had no agent caller. We replaced it before scoring and used fresh independent authors.

The [builder](builder.test.mjs) wrote explicit expected recipients. The [blind verifier](blind.test.mjs) maintained a separate model from the same public actions. Both stayed within 140 nonblank lines, 24 scenarios and 20 seconds per version. A third author wrote the [variants](variants.mjs). Each suite caught all eight: reselecting at delivery, reporting Scout as Ada, falling back to the project, using one binding per flow, always using Ada's first flow, following her new flow at send, sharing a name across all flows and remembering the first shared notebook per caller. Both accepted the original and a copy. These faults change calls, not journal observations. Crashes don't count.

Both suites missed shared address maps between snapshots. The reviewer changed a later snapshot and changed an earlier one too. The law also ignored changes to the recorded addresses if the journal lists stayed the same. Four [regressions](recording.test.mjs) failed before the fix. Now each snapshot gets its own maps, and the law compares them with a separate copy of the originals. The fixture changes a binding; an earlier test name incorrectly attributed that action to Ada.

[How a caller saved a note and still said “unbound”](review.md) records the review findings, original misses, the separate check of the law itself and what the ordinary command caught afterward. The [latest comparison](review.md#5-what-changes-after-an-answer) sends rejected requests before and after a reopen and checks what the next caller sees. In the comparison tables, `pass` on a deliberately broken version is a miss. `caught` means an assertion exposed it.

## Limits

The host supplies identities, selects personal or project, and manages a queue of requests with unique IDs. It serializes the queue and active personal choices on a clean reopen. No abrupt exit, retry, stopped recipient, concurrent writer, installed room, authentication or authorization. No person or live agent signed in. The flow records the actor; Notes sees the Save ID and text, not a verified sender. We trust the initial addresses and complete reads from the in-memory journals. This is not proof against a forged history or of one physical execution per call.

Keep the independent reader and the separation of caller, flow and notebook. Don't carry the test's fixed names or caller table into a public API. The next question is different: if a Save reached the right notebook but its reply was lost, can the caller recover that answer without doing the work twice?
