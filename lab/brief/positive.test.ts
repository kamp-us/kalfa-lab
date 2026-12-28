import assert from "node:assert/strict"
import test from "node:test"
import { Effect, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { Brief, Rows, using } from "./Brief.ts"

// The notebook declarations don't depend on Brief.
const positive = Schema.Int.check(Schema.isGreaterThan(0))
const rebuilt = Schema.Number.check(Schema.isGreaterThan(0), Schema.isInt())
const range = Schema.isBetween({ minimum: 1, maximum: 99 })
const bounded = Schema.Int.check(range) // the same constraint as lab/blind/contract.ts
const decimal = Schema.Number.check(Schema.isGreaterThan(0), range)
const ids = { plain: Schema.Int, positive, bounded, rebuilt, decimal }
const book = (id: Schema.Number) => Program.make("Book", {
  args: {}, operations: {}, events: {},
  outputs: { active: Schema.Array(Schema.Struct({ text: Schema.String, id })) },
})

// Only direct required number fields in these rows, in one copy of Effect.
const evidence = (offered: Schema.Number, required: Schema.Number) => {
  const retained = required.ast.checks?.every(check => offered.ast.checks?.includes(check))
  return retained ? "retained" : "unknown"
}
const wanted = Rows.value.fields.id

test("a stricter offer goes one way; counting checks doesn't work", () => {
  assert.notEqual(positive, wanted) // the previous launch rule turns this away
  assert.equal(evidence(positive, wanted), "retained")
  assert.equal(evidence(wanted, positive), "unknown")
  assert(Schema.is(wanted)(0) && !Schema.is(positive)(0))
  for (const id of [positive, bounded, rebuilt, decimal]) assert.equal(id.ast.checks?.length, 2)
  assert.equal(evidence(bounded, wanted), "retained")
  assert(Schema.is(positive)(100) && !Schema.is(bounded)(100))
  assert.equal(evidence(decimal, wanted), "unknown")
  assert(Schema.is(decimal)(8.5) && !Schema.is(wanted)(8.5))
  assert.equal(evidence(rebuilt, wanted), "unknown")
  for (const id of [positive, rebuilt]) {
    assert.deepEqual([0, 7, 8.5, Number.MAX_SAFE_INTEGER + 1].map(n => Schema.is(id)(n)), [false, true, false, false])
  }
})

const store = () => memoryJournal({ fenced: true })
const cases = [
  ["plain", "launch"], ["positive", "launch"], ["bounded", "launch"],
  ["rebuilt", "unknown"], ["decimal", "unknown"],
  // The author supplies this one directly to see what the conservative decision costs.
  ["rebuilt", "manual"],
] as const
for (const [name, outcome] of cases) {
  test(`${outcome}: ${name}`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const Book = book(ids[name])
    const setup: string[] = [], reads: unknown[] = [], delivered: unknown[] = []
    const journal = store()
    const cart = { id: 7, text: "cart.ts" }, other = { id: 8, text: "login.ts" }
    let current = [cart, other]
    const BookLive = Book.implement(() => {
      setup.push("Book")
      const active = Effect.sync(() => {
        reads.push(structuredClone(current))
        return current
      })
      return Effect.succeed({ operations: {}, outputs: { active } })
    })
    const start = Effect.gen(function* () {
      const host = yield* open(Book, BookLive, store())
      const active = Effect.tap(host.client().outputs.active, rows => Effect.sync(() => {
        delivered.push(structuredClone(rows))
      }))
      return yield* open(Brief, env => {
        setup.push("Brief")
        return using(active)(env)
      }, journal)
    })
    const launch = Effect.gen(function* () {
      if (evidence(Book.outputs.active.value.fields.id, wanted) === "unknown") return undefined
      return yield* start
    })
    const brief = yield* (outcome === "manual" ? start : launch)
    if (outcome === "unknown") {
      assert.equal(brief, undefined)
      assert.deepEqual([setup, reads, delivered], [[], [], []])
      return
    }
    assert(brief)
    assert.deepEqual([setup, reads, delivered], [["Book", "Brief"], [], []])
    const expected = new Map<string, unknown>()
    const review = Effect.fnUntraced(function* (change: string, matches: number[], visits: unknown[]) {
      const input = { change, path: "cart.ts" }
      const data = { ...input, ids: matches }
      assert.deepEqual(yield* brief.client(change).operations.review(input), data)
      assert.deepEqual(setup, ["Book", "Brief"])
      assert.deepEqual(reads, visits)
      assert.deepEqual(delivered, visits)
      expected.set(change, [{ _tag: "event", name: "reported", data }])
      const log = yield* Effect.promise(() => journal.read('["Brief","log"]', 0))
      assert.equal(log._tag, "read")
      const records = log.entries.map(e => JSON.parse(e.record).record)
      const messages = records.filter(r => r._tag === "message")
      assert.deepEqual(records.filter(r => r._tag === "applied").map(r => r.sourceId), messages.map(r => r.id))
      const reports = messages.filter(r => r.msg._tag === "step_ok").map(({ msg }) => [msg.cmd.id, msg.value.events])
      assert.deepEqual(reports, [...expected])
    })
    const first = [cart, other]
    yield* review("one", [7], [first])
    current = [other]
    yield* review("two", [], [first, [other]])
    current = [{ id: 9, text: "cart.ts" }]
    yield* review("two", [], [first, [other]])
    yield* review("three", [9], [first, [other], [{ id: 9, text: "cart.ts" }]])
  })).pipe(Effect.timeout("6 seconds"))))
}
