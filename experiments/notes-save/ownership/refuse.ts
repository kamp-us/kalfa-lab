import assert from "node:assert/strict";
import { Effect, Exit, Stream } from "effect";
import { Journal } from "./src/index.ts";
import { memoryText, openOn } from "./src/internal/journal.ts";
import { connect } from "./bridge.ts";

// Reproduce the open failure. This is not the desired caller behavior.
const trial = Effect.gen(function* () {
  const memory = memoryText();
  const stream = "journal/notes";
  const logKey = JSON.stringify([stream, "log"]);
  const host = connect("step");
  const call = host.client().save({ text: "milk" });
  const isSuccess = (record: string) => {
    const msg = JSON.parse(record).record.msg;
    return msg?._tag === "step_ok" && msg.cmd.id === call.id;
  };
  let attempts = 0;
  const journal: typeof memory = {
    ...memory,
    appendFenced: async (key, records, expected) => {
      if (key === logKey && records.some(isSuccess)) {
        attempts++;
        throw Error("forced failure before the success record was written");
      }
      return memory.appendFenced(key, records, expected);
    },
  };
  const opened = yield* openOn(journal, stream, "notes", (f) => f());
  const outcome = yield* Stream.fromIterable(host.deliveries).pipe(
    host.settle, Stream.runDrain,
    Effect.provideService(Journal, { open: () => Effect.succeed(opened) }),
    Effect.exit,
  );
  const log = yield* Effect.promise(() => memory.read(logKey, 0));
  assert("entries" in log);
  assert.equal(attempts, 1);
  assert(Exit.isFailure(outcome));
  assert.equal(log.entries.some((entry) => isSuccess(entry.record)), false);
  assert.deepStrictEqual(host.held, []);
  assert.equal(yield* call.done, false);
  console.log("OPEN: journal write failed, no success persisted, stream failed, caller still pending");
});
await Effect.runPromise(Effect.scoped(trial).pipe(Effect.timeout("5 seconds")));
