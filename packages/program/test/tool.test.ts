import assert from "node:assert/strict"
import test from "node:test"
import { Effect, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { Program, State } from "@kalfa/program"
import { open, Tool } from "@kalfa/program/lab"

const Example = Program.make("ToolExample", {
  args: {}, operations: {}, events: {}, outputs: { number: Schema.Int },
})
class Paused extends Schema.TaggedError<Paused>()("Paused", {}) {}

// The first answer outlives a different initializer's refusal. Changing the
// plan must not let an unrelated call take it or complete without using it.
test("a different or missing Tool cannot consume an unfinished creation", async () => {
  const journal = memoryJournal({ fenced: true })
  const calls: string[] = []
  const attempt = (name: string | null, mode: "pause" | "catch" | "open" = "open") => {
    const setup = Example.implement(Effect.fn(function* () {
      const { number } = yield* State.Struct({ number: State.make(Schema.Int, 0) })
      if (name !== null) {
        const lookup = Tool.make(name, {
          parameters: Schema.Struct({ page: Schema.Int }), success: Schema.Int, error: Schema.Never,
          execute: ({ page }) => Effect.sync(() => { calls.push(name); return page + 1 }),
        })
        const write = Effect.flatMap(lookup({ page: 6 }), number.set)
        yield* Program.addInitializer(mode === "catch" ? Effect.asVoid(Effect.exit(write)) : write)
      }
      yield* Program.addInitializer(mode === "pause" ? new Paused() : Effect.void)
      return { operations: {}, outputs: { number: number.get } }
    }))
    return Effect.scoped(Effect.gen(function* () {
      const host = yield* open(Example, setup, journal)
      return yield* host.client().outputs.number
    }))
  }
  assert(await Effect.runPromise(Effect.flip(attempt("Lookup", "pause"))) instanceof Paused)
  assert.deepEqual(calls, ["Lookup"])
  await assert.rejects(Effect.runPromise(attempt("Other")), /Tool input changed/)
  await assert.rejects(Effect.runPromise(attempt("Other", "catch")), /Saved Tool call missing/)
  await assert.rejects(Effect.runPromise(attempt(null)), /Saved Tool call missing/)
  assert.equal(await Effect.runPromise(attempt("Lookup")), 7)
  assert.deepEqual(calls, ["Lookup"])
})

// Type checks on the packed package. Replaying a read skips execute, so any
// staged state write must be outside the Tool.
const types = Effect.gen(function* () {
  const { number } = yield* State.Struct({ number: State.make(Schema.Int, 0) })
  Tool.make("Write", {
    parameters: Schema.String, success: Schema.Void, error: Schema.Never,
    // @ts-expect-error Tool execution can't stage Program writes
    execute: () => number.set(7),
  })
  Tool.make("WrongError", {
    parameters: Schema.String, success: Schema.Int, error: Schema.Never,
    // @ts-expect-error an executor cannot widen the declared error
    execute: () => Effect.fail(new Paused()),
  })
  Tool.make("WrongSuccess", {
    parameters: Schema.String, success: Schema.Literal("dark"), error: Schema.Never,
    // @ts-expect-error an executor cannot widen the declared success
    execute: () => Effect.succeed("light" as const),
  })
  const read = Tool.make("Read", {
    parameters: Schema.String, success: Schema.Int, error: Schema.Never,
    execute: value => Effect.succeed(value.length),
  })
  // @ts-expect-error a caller cannot pass an undeclared input
  read(7)
  // @ts-expect-error an output cannot run an initializer Tool
  Example.implement(() => Effect.succeed({ operations: {}, outputs: { number: read("number") } }))
})
