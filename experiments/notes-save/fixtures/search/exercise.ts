// One in-memory host and output receiver. No RPC. Operations commit in order.
import { defineMachine } from "@kampus/tea";
import { run, type Stopped, type StoreFailed } from "@kampus/tea/effect";
import { Effect } from "effect";
import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { Notes, NotesLive } from "../notes/notes.ts";
import { clientOf, type Host } from "../notes/client.ts";
import { Announce, emit, Markdown, prepare, Read, Write } from "../notes/fixture.ts";
import { Rules } from "../notes/policy.ts";
import { reader, receive, type Snapshot, type Tape } from "./reader.ts";

export type Scenario = { readonly saves: readonly string[]; readonly text: string };
export type Variant = "original" | "copy" | "repeat" | "leak" | "wrong-reply";
type Cells = Record<string, unknown>;
type Commit = { _tag: "commit"; data: Cells; events: unknown[] };
const notebook = defineMachine({
  types: { model: {} as Cells, msg: {} as Commit, ctx: {} as { initial: Cells } },
  init: (loaded, ctx) => [loaded ?? ctx.initial, []],
  update: { commit: (_, message) => [message.data, []] },
});

export const openNotebook = Effect.fn(function* (variant: "original" | "copy") {
  const args = { title: "Work", source: "notes.md" };
  const { handlers, create } = yield* prepare(NotesLive({ args, emit }));
  const initial: Cells = {};
  yield* create.pipe(
    Effect.provideService(Write, initial),
    Effect.provideService(Markdown, () => Effect.succeed([])),
    Effect.provideService(Rules, { accepts: () => true }),
  );
  const hostRun = yield* (yield* run(notebook, { ctx: { initial } })).ready;
  const view = yield* (yield* run(reader, {})).ready;
  const commits: Commit[] = [];
  const detach = hostRun.observe((message) => commits.push(structuredClone(message)));
  const publish = (rows: Snapshot["rows"]) => view.dispatch(receive(structuredClone(rows)));
  const read = <A>(out: Effect.Effect<A, never, Read>) =>
    Effect.suspend(() => Effect.provideService(out, Read, hostRun.getState()));
  const call = <A, E>(operation: Effect.Effect<A, E, Read | Write | Announce>) =>
    Effect.gen(function* () {
      const data = structuredClone(hostRun.getState());
      const events: unknown[] = [];
      const result = yield* operation.pipe(
        Effect.provideService(Read, data),
        Effect.provideService(Write, data),
        Effect.provideService(Announce, (name, payload) => events.push([name, payload])),
      );
      if (events.length || !same(data, hostRun.getState())) {
        yield* hostRun.dispatch({ _tag: "commit", data, events });
        yield* publish(yield* read(handlers.outputs.active));
      }
      return result;
    });
  const host: Host<Stopped | StoreFailed> = { call, read };
  const copy = ({ text }: { text: string }) =>
    Effect.map(handlers.outputs.active, (rows) =>
      structuredClone(rows).filter((note) => note.text.indexOf(text) !== -1),
    );
  const me = clientOf(
    Notes,
    variant === "copy"
      ? {
          ...handlers,
          operations: { ...handlers.operations, find: copy },
        }
      : handlers,
    host,
  );
  const you = clientOf(
    { operations: {}, outputs: Notes.outputs },
    {
      operations: {},
      outputs: { active: Effect.sync(() => view.getState().rows) },
    },
    host,
  );
  assert.deepEqual(Object.keys(you.operations), []);
  // Read the same captured public Effect on every notification. The recorder
  // knows the receiver's delivery number, but nothing about notebook state.
  const active = you.outputs.active;
  const snapshot = (): Snapshot =>
    structuredClone({
      sequence: view.getState().sequence,
      rows: Effect.runSync(active),
    });
  const log: Snapshot[] = [];
  const unsubscribe = view.subscribe(() => log.push(snapshot()));
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      unsubscribe();
      detach();
    }),
  );
  const editor = clientOf(
    {
      operations: {
        archive: Notes.operations.archive,
        save: Notes.operations.save,
      },
      outputs: {},
    },
    handlers,
    host,
  );
  return { me, editor, snapshot, log, publish, commits, idle: view.idle };
});

export const exercise = (scenario: Scenario, variant: Variant) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { me, snapshot, log, publish, commits, idle } = yield* openNotebook(
        variant === "copy" ? "copy" : "original",
      );
      const saved = yield* Effect.forEach(scenario.saves, (text) => me.operations.save({ text }));
      const before = snapshot();
      const [first] = saved;
      assert.ok(first, "the archive control requires at least one saved note");
      assert.deepEqual(before.rows, saved);
      assert.deepEqual(log.at(-1), before);
      const from = log.length;
      const input = { text: scenario.text };
      // Fault in the local reply route, not in Notes. Misroute the private reply
      // to the shared view, then restore it before the searcher's call returns.
      const find = Effect.fn(function* (query: typeof input) {
        const result = yield* me.operations.find(query);
        if (variant === "leak") yield* publish(result);
        if (variant === "leak" || variant === "repeat") yield* publish(yield* me.outputs.active);
        return variant === "wrong-reply" ? [] : result;
      });
      const reply = yield* find(input);
      yield* idle();
      const after = snapshot();
      const tape: Tape = { input, reply, before, deliveries: log.slice(from), after };
      // A real change after the interval must still reach this same reader.
      yield* me.operations.archive({ id: first.id });
      assert.deepEqual(log.at(-1)?.rows, saved.slice(1));
      assert.equal(log.at(-1)?.sequence, after.sequence + 1);
      return { tape, commits };
    }),
  );
