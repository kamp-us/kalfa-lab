/** Disposable, single-writer host. Only the test imports this entry, never the Notes author. */
import { isLoggedStore } from "@demlik/tea";
import type { FencedJournal } from "@demlik/tea/persistence";
import { Effect, Exit, Option, Result, Schema, type Scope, Semaphore } from "effect";
import type { Opened } from "./Journal.ts";
import { Location } from "./State.ts";
import type { DeliveryId } from "./Step.ts";
import { checkedOf, declare, type Declaration } from "./internal/declaration.ts";
import { deliverEncoded, mint } from "./internal/delivery.ts";
import { implement, partsFrom, type Setup as Bound } from "./internal/implementation.ts";
import { onceMore, openOn, storeFor } from "./internal/journal.ts";
import { logged } from "./internal/machine.ts";
import { type Client, decode, encode, type Setup, type Spec, type Trouble } from "./internal/operations.ts";
import { bootLife, mintPid } from "./internal/process.ts";
import { emit } from "./internal/step.ts";

const same = Schema.toEquivalence(Schema.Json);
const trouble = (id: DeliveryId, _tag: Trouble["_tag"]): Trouble => ({ _tag, id });

// Read the validated log, not the return value of a possibly replayed handler. A
// step_ok message alone is not proof that its changes have been applied.
const lookup = (place: Opened, id: DeliveryId, request: Schema.Json) => Effect.tryPromise({
  try: async () => {
    const store = storeFor(place);
    if (!isLoggedStore(store)) throw Error("not a logged store");
    const { records } = await store.readLog();
    const applied = new Set(records.flatMap(({ record }) => record._tag === "applied" ? [record.sourceId] : []));
    let accepted = false;
    for (const { record } of records) {
      if (record._tag !== "message") continue;
      const got = logged.message.safeParse(record.msg);
      if (!got.success) throw Error("invalid journal message");
      const m = got.data;
      if (m._tag === "input" && m.id === id) {
        if (!same(m.message, request)) return { kind: "conflict" } as const;
        accepted = true;
      }
      if ((m._tag !== "step_ok" && m._tag !== "step_err") || m.cmd._tag !== "step" || m.cmd.id !== id) continue;
      if (!accepted || !same(m.cmd.message, request)) return { kind: "conflict" } as const;
      if (!applied.has(record.id)) break;
      const end = "value" in m ? m.value : m.error;
      const reply = typeof end === "object" && end !== null && "reply" in end ? end.reply : undefined;
      return { kind: "answered", ok: m._tag === "step_ok", reply } as const;
    }
    return { kind: accepted ? "pending" : "absent" } as const;
  },
  catch: () => trouble(id, "OutcomeUnknown"),
});

// Reuse the real binder, journal, step buffer, events and tea recovery. This
// experiment has no startup work, external services or arguments.
export function open<D extends Spec & { readonly name: string }>(
  program: D, setup: Setup<NoInfer<D>>, journal: FencedJournal,
): Effect.Effect<{ client: (retry?: DeliveryId) => Client<D> }, unknown, Scope.Scope> {
  return Effect.gen(function* () {
    if (Object.keys(program.args).length) throw Error("only argument-free programs in this test");
    const operations = new Map(Object.entries(program.operations));
    const inputs = Object.fromEntries(Array.from(operations, ([k, op]) => [k, op.input.annotate({ actions: [] })]));
    const declaration = declare(program.name, {
      args: {}, inputs, outputs: program.outputs, events: program.events, startup: { actions: [] }, needs: [],
    });
    const checked = Result.getOrThrow(checkedOf(declaration)).declaration;
    const handlers = yield* setup({
      args: {} as D["args"],
      emit: (name, value) => emit(checked, name, value),
    }).pipe(Effect.provideService(Location, { path: [], claimed: new Set<string>() }));
    for (const key of Object.keys(program.outputs)) {
      if (!Effect.isEffect(handlers.outputs[key])) throw Error(`missing output: ${key}`);
    }
    const implementation = implement(checked, {
      inputs: handlers.operations,
      outputs: () => Effect.all(handlers.outputs),
    } as unknown as Bound<Declaration>);
    const parts = Result.getOrThrow(partsFrom({ declaration: checked, implementation }));
    const key = `journal/${program.name}`;
    const opened = yield* openOn(journal, key, program.name, onceMore(key));
    const life = yield* bootLife({ ...parts, operations }, { args: undefined, hasArgs: false }, opened, {
      self: { name: program.name, pid: yield* mintPid }, ready: Effect.void,
    });
    yield* life.recovered;
    const serial = yield* Semaphore.make(1);
    let stopped = false;
    const call = (name: string, data: unknown, retry?: DeliveryId) => serial.withPermit(Effect.gen(function* () {
      const id = retry ?? (yield* mint);
      const op = operations.get(name)!;
      const input = yield* encode(op.input, data).pipe(Effect.mapError(() => trouble(id, "NotAccepted")));
      const request = { _tag: name, data: input };
      let found = yield* lookup(opened, id, request);
      if (found.kind === "absent") {
        if (stopped) return yield* Effect.fail(trouble(id, "NotAccepted"));
        const delivery = deliverEncoded(request, { id, metadata: {}, link: undefined });
        const exit = yield* Effect.exit(life.handle(delivery));
        if (Exit.isFailure(exit)) stopped = true;
        found = yield* lookup(opened, id, request);
      }
      switch (found.kind) {
        case "absent": return yield* Effect.fail(trouble(id, "NotAccepted"));
        case "conflict": return yield* Effect.fail(trouble(id, "RequestConflict"));
        case "pending": return yield* Effect.fail(trouble(id, "OutcomeUnknown"));
        case "answered": {
          if (found.reply === undefined) return yield* Effect.fail(trouble(id, "ReplyUnreadable"));
          const value = yield* decode(found.ok ? op.success : op.error, found.reply).pipe(
            Effect.mapError(() => trouble(id, "ReplyUnreadable")),
          );
          return found.ok ? value : yield* Effect.fail(value);
        }
      }
    }));
    const read = (name: string) => serial.withPermit(Effect.gen(function* () {
      if (stopped) throw Error("reopen before reading a stopped host");
      const current = Option.getOrThrow(yield* life.present) as Record<string, unknown>;
      return current[name];
    }));
    // Erase the dynamic keys only here. The schema selected by each key checks the result above.
    const client = (retry?: DeliveryId) => ({
      operations: Object.fromEntries(Array.from(operations.keys(), (name) => [name, (data: unknown) => call(name, data, retry)])),
      outputs: Object.fromEntries(Object.keys(program.outputs).map((name) => [name, read(name)])),
    }) as Client<D>;
    return { client };
  }) as Effect.Effect<{ client: (retry?: DeliveryId) => Client<D> }, unknown, Scope.Scope>;
}
