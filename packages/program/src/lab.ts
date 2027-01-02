/** Single-writer test host. Neither the author nor the caller imports this entry. */
import { logState, StoreConflictError } from "@kampus/tea"
import { run, StoreFailed } from "@kampus/tea/effect"
import type { FencedJournal } from "@kampus/tea/persistence"
import { Effect, Exit, Fiber, Schema, type Scope, Semaphore } from "effect"
import type { Client, Declaration, Handlers, OutcomeUnknown, Setup } from "./Program.js"
import { Announce, Read, type Write } from "./internal/context.js"
import { prepare, type Construction, type Job } from "./internal/initializers.js"
import { decode, encode, execute } from "./internal/execute.js"
import { answerFor, machine, storeFor } from "./internal/machine.js"
import { type CreationTool, make, withTool } from "./internal/tool.js"

export type { CreationTool } from "./internal/tool.js"
export const Tool = { make }

export interface Host<D extends Declaration> {
  readonly client: (fixedId?: string) => Client<D>
  readonly recover: (pending: OutcomeUnknown) => Pick<Client<D>, "operations">
}
const same = Schema.toEquivalence(Schema.Json)
const validId = Schema.is(Schema.NonEmptyString)
const appendFailed = Schema.is(Schema.Struct({ _tag: Schema.Literal("journal_io"), operation: Schema.Literal("append") }))
const isPending = Schema.is(Schema.TaggedStruct("OutcomeUnknown", {
  notebook: Schema.NonEmptyString, id: Schema.NonEmptyString,
}))
type Action = { submit: string | undefined } | { lookup: OutcomeUnknown }

// Read each declared property once. A getter can return a different function after creation.
function checked(program: Declaration, { operations, outputs }: Handlers<Declaration>): Handlers<Declaration> {
  return {
    operations: Object.fromEntries(Object.keys(program.operations).map(name => {
      const handler = Object.hasOwn(operations, name) && operations[name]
      if (typeof handler !== "function") throw new TypeError(`Missing operation: ${name}`)
      return [name, handler]
    })),
    outputs: Object.fromEntries(Object.keys(program.outputs).map(name => {
      const output = outputs[name]
      if (!Effect.isEffect(output)) throw new TypeError(`Missing output: ${name}`)
      return [name, output]
    })),
  }
}

type Args<D extends Declaration> = Parameters<Setup<D>>[0]["args"]
// Spreading an optional tuple may explicitly pass undefined for the whole record.
// This does not make required fields or even one field of a supplied record nullable.
export type Startup<D extends Declaration> = keyof D["args"] extends never ? [args?: Record<string, never> | undefined]
  : {} extends Args<D> ? [args?: Args<D> | undefined] : [args: Args<D>]

export function open<D extends Declaration & { readonly name: string }, T extends Construction>(
  program: D, setup: Setup<NoInfer<D>, Handlers<NoInfer<D>>, T>, journal: FencedJournal,
  ...start: NoInfer<Startup<D>>
): Effect.Effect<Host<D>, StoreFailed | Effect.Error<Job<T>>, Scope.Scope | Exclude<Exclude<Effect.Services<Job<T>>, Read | Write>, CreationTool>> {
  return Effect.gen(function* () {
    const store = storeFor(journal, program.name)
    const configured = Object.keys(program.args).length > 0
    const supplied = start[0] === undefined ? {} : start[0]
    // Effect's empty Struct admits non-null values, including primitives.
    if (!configured && (!Schema.is(Schema.Record(Schema.String, Schema.Never))(supplied) ||
        Object.keys(supplied).length)) throw new TypeError(`${program.name} takes no startup arguments`)
    const schema = Schema.Struct(program.args)
    const args = yield* encode(schema, configured ? supplied : {}).pipe(Effect.orDie)
    const checkLaunch = Effect.gen(function* () {
      const previous = yield* Effect.tryPromise({
        try: () => logState(machine, store),
        catch: cause => new StoreFailed({ operation: "load", cause }),
      })
      const original = previous ? previous.args ?? {} : args
      if (!same(original, args)) throw new Error(`Startup arguments changed for ${program.name}`)
      return original
    })
    // Configured handlers must never be built with a replacement's arguments.
    // With no parameters, preserve handler validation before touching storage.
    const original = configured ? yield* checkLaunch : args
    const decoded = yield* decode(schema, original).pipe(Effect.orDie)
    const { handlers: built, create } = yield* prepare(() => setup({
      args: decoded as Args<D>,
      emit: (name, data) => Effect.map(Announce, send => send(name, data)),
    }))
    const handlers = checked(program, built)
    if (!configured) yield* checkLaunch // Don't erase a prior launch by dropping its declaration.

    let stopped = false
    let failure: unknown
    const boot = yield* run(machine, {
      ctx: { notebook: crypto.randomUUID(), initialize: !!create, args }, store,
      interpret: {
        init: (_cmd, ctx?: unknown) => Effect.gen(function* () {
          // On wake tea applies surviving answers before it retries an unconfirmed command.
          const current = yield* Effect.tryPromise({
            try: () => logState(machine, store),
            catch: cause => new StoreFailed({ operation: "load", cause }),
          })
          if (!current) throw new Error("Missing notebook")
          if (current.cells !== null) return
          if (!create) throw new Error("Pending creation needs its initializers")
          return yield* withTool(create, ctx)
        }),
        step: execute(program, handlers),
      },
      onError: cause => { stopped = true; failure ??= cause },
    })
    const live = yield* boot.ready
    yield* live.idle()
    // tea reports failures writing the follow-up message to onError, not ready.
    if (stopped) {
      if (failure instanceof StoreConflictError || (failure instanceof Error && appendFailed(failure.cause))) {
        return yield* Effect.fail(new StoreFailed({ operation: "save", cause: failure }))
      }
      throw failure
    }
    if (live.getState().cells === null) throw new Error("Notebook creation did not finish")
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
        const cells = live.getState().cells
        if (stopped || cells === null) throw new Error("Reopen the notebook before reading")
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
