// Reduced from the independent verifier's nested-caught case. The first 24
// histories never read a just-changed counter inside an explicit transaction.
import assert from "node:assert/strict"
import { Program, State } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { memoryJournal } from "@kampus/tea/mem"
import { Effect, Schema } from "effect"

const Counter = Program.make("Counter", {
  args: {}, events: {}, outputs: { count: Schema.Int },
  operations: { add: { input: Schema.Int, success: Schema.Int, error: Schema.Never } },
})
const live = Counter.implement(() => Effect.gen(function* () {
  const { count } = yield* State.Struct({ count: State.make(Schema.Int, 0) })
  const add = Effect.fn(function* (amount: number) {
    yield* count.update(n => n + 1)
    return yield* Effect.tx(Effect.gen(function* () {
      const inner = Effect.tx(Effect.gen(function* () {
        yield* count.update(n => n + amount)
        return yield* Effect.fail("caught")
      }))
      // The outer block succeeds. Effect's nested blocks share the same changes.
      yield* Effect.catch(inner, () => Effect.void)
      return yield* count.get
    }))
  })
  return { operations: { add }, outputs: { count: count.get } }
}))

const journal = memoryJournal({ fenced: true })
for (const reopening of [false, true]) {
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Counter, live, journal)
    const first = host.client("first")
    const second = host.client("second")
    const answer = yield* first.operations.add(100)
    assert.equal(yield* first.outputs.count, reopening ? 202 : 101)
    assert.equal(answer, 101)
    assert.equal(yield* second.operations.add(100), 202)
    assert.equal(yield* second.outputs.count, 202)
    if (reopening) {
      const conflict = yield* Effect.result(first.operations.add(99))
      assert.equal(conflict._tag, "Failure", "reusing an ID with different input must fail")
      assert.deepEqual(conflict.failure, { _tag: "RequestConflict", id: "first" })
      assert.equal(yield* first.operations.add(100), 101)
      assert.equal(yield* first.outputs.count, 202)
    }
  })))
}
console.log("Same counter across blocks: 101, 202, replay both, reject changed input")
