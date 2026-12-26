// Test host for one live notebook. The reply path is separate from the caller slots.
import { Cause, Deferred, Effect, Exit, Option, Schema } from "effect";
import { Program } from "./src/index.ts";
import { labelled } from "./src/internal/Labelled.test-support.ts";
import { partsOf } from "./src/internal/parts.ts";
import type { Labelled } from "./src/internal/process.ts";
import { notes, save } from "./source.ts";
import { spec } from "./notes.ts";

const op = spec.operations.save;
type Id = typeof Program.DeliveryId.Type;
type Note = typeof op.success.Type;
type Invalid = typeof op.error.Type;
type Message = { _tag: "save"; data: typeof op.input.Type };
type Reply = { id: Id } & (
  | { kind: "success"; value: Note }
  | { kind: "failure"; error: Invalid }
);

function checked(value: unknown): Note {
  if (!Schema.is(op.success)(value)) throw Error("Invalid Save result");
  return structuredClone(value);
}

export function connect(signal: "output" | "step") {
  const pending = new Map<Id, Deferred.Deferred<Note, Invalid>>();
  const deliveries: Program.Delivery<Message>[] = [];
  const held: Reply[] = [];

  const client = () => ({
    save(data: Message["data"]) {
      const id = Program.DeliveryId.make(crypto.randomUUID());
      const slot = Deferred.makeUnsafe<Note, Invalid>();
      pending.set(id, slot);
      deliveries.push(Program.deliver({ _tag: "save", data }, { id }));
      return { id, reply: Deferred.await(slot), done: Deferred.isDone(slot) };
    },
  });

  function hold(id: Id, result: Exit.Exit<unknown, unknown>) {
    if (!pending.has(id)) throw Error("Unexpected delivery");
    if (Exit.isSuccess(result)) {
      held.push({ id, kind: "success", value: checked(result.value) });
    } else {
      const error = Option.getOrThrow(Cause.findErrorOption(result.cause));
      if (!Schema.is(op.error)(error)) throw Error("Unexpected failure");
      held.push({ id, kind: "failure", error });
    }
  }

  // First trial: retain the actual return, then wait for a matching `shown`.
  // Never look at the list to guess what the handler returned.
  const staged = new Map<Id, Note>();
  const program = notes((input) => save(input).pipe(
    Effect.map(checked),
    Effect.tap((value) => signal === "output"
      ? Effect.map(Program.Step, ({ id }) => staged.set(id, value))
      : Effect.void),
  ));
  const observe = (step: Labelled) => {
    if (signal !== "output") return;
    hold(step.answers, step._tag === "shown"
      ? Exit.succeed(staged.get(step.answers))
      : Exit.failCause(step.cause));
  };

  // Second trial: only the private runtime patch calls this at step completion.
  if (signal === "step") Object.assign(partsOf(program), { reply: hold });

  const release = (reply: Reply) => Effect.gen(function* () {
    const slot = pending.get(reply.id);
    if (!slot) throw Error("Unknown or already delivered reply");
    pending.delete(reply.id);
    return reply.kind === "success"
      ? yield* Deferred.succeed(slot, reply.value)
      : yield* Deferred.fail(slot, reply.error);
  });
  return { client, deliveries, settle: labelled(program), observe, held, release };
}
