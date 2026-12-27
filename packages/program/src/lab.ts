/** Single-writer test host. Neither the author nor the caller imports this entry. */
import { logState } from "@kampus/tea"
import { run } from "@kampus/tea/effect"
import type { FencedJournal } from "@kampus/tea/persistence"
import { Effect, Exit, Fiber, Schema, type Scope, Semaphore } from "effect"
import type { Client, Declaration, Handlers, OutcomeUnknown, Setup } from "./Program.js"
import { Announce, Location, Read } from "./internal/context.js"
import { decode, encode, execute } from "./internal/execute.js"
import { answerFor, machine, storeFor } from "./internal/machine.js"

export interface Host<D extends Declaration> {
  readonly client: (fixedId?: string) => Client<D>
  readonly recover: (pending: OutcomeUnknown) => Pick<Client<D>, "operations">
}
const same = Schema.toEquivalence(Schema.Json)
const validId = Schema.is(Schema.NonEmptyString)
const isPending = Schema.is(Schema.TaggedStruct("OutcomeUnknown", {
  notebook: Schema.NonEmptyString, id: Schema.NonEmptyString,
}))
type Action = { submit: string | undefined } | { lookup: OutcomeUnknown }

export function open<D extends Declaration & { readonly name: string }>(
  program: D, setup: Setup<NoInfer<D>>, journal: FencedJournal,
): Effect.Effect<Host<D>, unknown, Scope.Scope> {
  return Effect.gen(function* () {
    if (Object.keys(program.args).length) throw new Error("Only argument-free programs in this lab")
    const handlers: Handlers<Declaration> = yield* setup({
      args: {} as D["args"],
      emit: (name, data) => Effect.map(Announce, send => send(name, data)),
    }).pipe(Effect.provideService(Location, { path: [], used: new Set<string>() }))
    for (const name of Object.keys(program.operations)) {
      if (!Object.hasOwn(handlers.operations, name) || typeof handlers.operations[name] !== "function") {
        throw new TypeError(`Missing operation: ${name}`)
      }
    }
    for (const name of Object.keys(program.outputs)) {
      if (!Effect.isEffect(handlers.outputs[name])) throw new TypeError(`Missing output: ${name}`)
    }

    const store = storeFor(journal, program.name)
    let stopped = false
    const boot = yield* run(machine, {
      ctx: { notebook: crypto.randomUUID() }, store,
      interpret: { step: execute(program, handlers) },
      onError: () => { stopped = true },
    })
    const live = yield* boot.ready
    yield* live.idle()
    const { notebook } = live.getState()
    const scope = yield* Effect.scope
    const serial = yield* Semaphore.make(1)
    yield* Effect.addFinalizer(() => Effect.sync(() => { stopped = true }))

    // A failed append can have landed. Ask tea for applied state without waking the notebook.
    // Only if that has no answer do we need to distinguish admission from rejection.
    const afterFailure = (pending: OutcomeUnknown) => Effect.tryPromise({
      try: async () => {
        const stored = await logState(machine, store)
        if (!stored || stored.notebook !== notebook) throw new Error("Missing original notebook")
        const answer = answerFor(stored, pending.id)
        if (answer) return answer
        const { records } = await store.readLog()
        for (const { record } of records) {
          if (record._tag === "message" && record.msg._tag === "call" && record.msg.id === pending.id) {
            return record.msg // Its input is known even when the answer isn't.
          }
        }
        return undefined
      },
      catch: () => pending,
    })

    // A caller owns its wait, not tea's ongoing write. The notebook owns the turn
    // until the answer is applied or the host stops accepting work.
    const call = (operation: string, data: unknown, action: Action) => Effect.gen(function* () {
      const recovering = "lookup" in action
      const pending: OutcomeUnknown = recovering ? action.lookup : {
        _tag: "OutcomeUnknown", notebook, id: action.submit ?? crypto.randomUUID(),
      }
      const { id } = pending
      if (pending.notebook !== notebook) return yield* Effect.fail(pending)
      const op = program.operations[operation]!
      const rejected = { _tag: "NotAccepted", id } as const
      if (!validId(id)) return yield* Effect.fail(rejected)
      const conflict = { _tag: "RequestConflict", id } as const
      // Queue an encoded copy, never the caller's mutable object.
      const input = yield* encode(op.input, data).pipe(Effect.mapError(() => recovering ? conflict : rejected))
      const turn = Effect.gen(function* () {
        let answer = answerFor(live.getState(), id)
        if (!answer && !recovering && !stopped) {
          const sent = yield* Effect.exit(live.dispatch({ _tag: "call", id, operation, input }, { id }))
          answer = answerFor(live.getState(), id)
          if (Exit.isFailure(sent) || !answer) stopped = true
        }
        const known = answer ?? (stopped ? yield* afterFailure(pending) : undefined)
        if (!known) return yield* Effect.fail(recovering ? pending : rejected)
        if (known.operation !== operation || !same(known.input, input)) return yield* Effect.fail(conflict)
        if (!("reply" in known)) return yield* Effect.fail(pending)
        const value = yield* decode(known.ok ? op.success : op.error, known.reply).pipe(
          Effect.mapError(() => ({ _tag: "ReplyUnreadable", id } as const)),
        )
        return known.ok ? value : yield* Effect.fail(value)
      })
      return yield* turn.pipe(serial.withPermit, Effect.forkIn(scope, { startImmediately: true }), Effect.flatMap(Fiber.join))
    })
    // Object.entries erases each key's relation to its schema. Restore it only at this boundary.
    const methods = (action: Action) => Object.fromEntries(Object.keys(program.operations).map(name =>
      [name, (data: unknown) => call(name, data, action)],
    )) as Client<D>["operations"]
    const outputs = Object.fromEntries(Object.entries(program.outputs).map(([name, schema]) => [name,
      serial.withPermit(Effect.gen(function* () {
        if (stopped) throw new Error("Reopen the notebook before reading")
        const cells = live.getState().cells
        const value = yield* Effect.provideService(handlers.outputs[name]!, Read, key => cells[key])
        if (!Schema.is(schema)(value)) throw new TypeError(`Invalid output: ${name}`)
        return value
      })),
    ])) as Client<D>["outputs"]
    return {
      client: (submit?: string) => ({ operations: methods({ submit }), outputs }),
      recover: (pending: OutcomeUnknown) => {
        if (!isPending(pending)) throw new TypeError("Expected an uncertain call")
        return { operations: methods({ lookup: { ...pending } }) }
      },
    }
  })
}
