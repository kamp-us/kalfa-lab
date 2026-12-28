import assert from "node:assert/strict"
import test from "node:test"
import { Effect, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { Brief, type Reader, Rows, Unavailable, using } from "./Brief.ts"

// The providers declare active independently of the consumer's schema.
const numbers = Schema.Array(Schema.Struct({ id: Schema.Number, text: Schema.String }))
const integers = Schema.Array(Schema.Struct({ text: Schema.String, id: Schema.Int, color: Schema.String }))
const strings = Schema.Array(Schema.Struct({ id: Schema.String, text: Schema.String }))
const book = <S extends Schema.Codec<unknown, unknown>>(active: S) => Program.make("Book", {
  args: {}, operations: {}, events: {}, outputs: { active },
})
const Wide = book(numbers), Extra = book(integers), Text = book(strings)

// Two producers accept the same stored example. Only one converts the string to an integer.
const mixed = Schema.Union([Schema.Int, Schema.String])
const parsed = Schema.Union([Schema.Int, Schema.NumberFromString.check(Schema.isInt())])
const Mixed = book(Schema.Array(Schema.Struct({ id: mixed, text: Schema.String })))
const Parsed = book(Schema.Array(Schema.Struct({ id: parsed, text: Schema.String })))

function typeChecks(wide: Program.Client<typeof Wide>, extra: Program.Client<typeof Extra>,
  text: Program.Client<typeof Text>, raw: Program.Client<typeof Mixed>, converted: Program.Client<typeof Parsed>) {
  using(wide.outputs.active) // number, including 7.5
  using(extra.outputs.active)
  // @ts-expect-error a string ID isn't a number
  using(text.outputs.active)
  using(converted.outputs.active)
  // @ts-expect-error a string is still possible after this producer reads the row
  using(raw.outputs.active)
  // @ts-expect-error adding a value check must not legalize a string reader
  checked(text.outputs.active)
  // @ts-expect-error the mixed reader is already known to be too wide
  checked(raw.outputs.active)
  using(checked(wide.outputs.active))
  using(checked(extra.outputs.active))
  using(checked(converted.outputs.active))
}

const checkRows = (rows: unknown): Reader => Schema.is(Rows)(rows)
  ? Effect.succeed(rows)
  : Effect.fail(new Unavailable())
const checked = (active: Reader): Reader => Effect.flatMap(active, checkRows)

const store = () => memoryJournal({ fenced: true })
test("a counterexample can rule an output out without running it", () => {
  // Use the value side of the declaration, not the stored format. Silence isn't a pass.
  const witnesses = [7.5, "10"].map(id => [{ id, text: "login.ts" }])
  const conflicts = (offered: Schema.Codec<unknown, unknown>) => witnesses.filter(rows =>
    Schema.is(offered)(rows) && !Schema.is(Rows)(rows))
  assert.deepEqual(conflicts(Wide.outputs.active), [witnesses[0]])
  assert.deepEqual(conflicts(Text.outputs.active), [witnesses[1]])
  assert.deepEqual(conflicts(Mixed.outputs.active), [witnesses[1]])
  assert.deepEqual(conflicts(Parsed.outputs.active), [])
  // A too-small sample misses a real mismatch.
  const other = book(Schema.Array(Schema.Struct({ id: Schema.Literal(0.5), text: Schema.String })))
  assert.deepEqual(conflicts(other.outputs.active), [])
  const missed = [{ id: 0.5, text: "login.ts" }]
  assert(Schema.is(other.outputs.active)(missed) && !Schema.is(Rows)(missed))
})

test("neither object identity nor the stored example decides what a reader gets", () => {
  assert.notEqual(Extra.outputs.active, Rows)
  const stored = [{ id: 7, text: "cart.ts" }, { id: "10", text: "login.ts" }]
  for (const offered of [Mixed.outputs.active, Parsed.outputs.active]) {
    assert.equal(Schema.is(Schema.toEncoded(offered))(stored), true)
  }
  assert.equal(Schema.is(Rows)(Schema.decodeUnknownSync(Mixed.outputs.active)(stored)), false)
  assert.equal(Schema.is(Rows)(Schema.decodeUnknownSync(Parsed.outputs.active)(stored)), true)
})

for (const variant of ["direct", "checked", "extra", "mixed", "parsed"] as const) {
  test(`active: ${variant}`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    let id: number | string = 9, match = 7
    const reads: unknown[] = []
    const outputOf = <S extends Schema.Codec<unknown, unknown>>(schema: S) => Effect.gen(function* () {
      const Book = book(schema)
      const active = Effect.sync(() => {
        const rows = Schema.decodeUnknownSync(schema)([
          { id: match, text: "cart.ts", color: "red" },
          { id, text: "login.ts", color: "blue" },
        ])
        reads.push(rows)
        return rows
      })
      const host = yield* open(Book, Book.implement(() => Effect.succeed({ operations: {}, outputs: { active } })), store())
      return host.client().outputs.active
    })
    const journal = store()
    const reader: Reader = yield* Effect.gen(function* () {
      switch (variant) {
        case "direct": return yield* outputOf(Wide.outputs.active)
        case "checked": return checked(yield* outputOf(Wide.outputs.active))
        case "extra": return checked(yield* outputOf(Extra.outputs.active))
        // Negative control only: bypass the typed entry to test the raw value check in isolation.
        case "mixed": return Effect.flatMap(yield* outputOf(Mixed.outputs.active), checkRows)
        case "parsed": return checked(yield* outputOf(Parsed.outputs.active))
      }
    })
    const delivered: unknown[] = []
    const observed = Effect.tap(reader, rows => Effect.sync(() => { delivered.push(structuredClone(rows)) }))
    const brief = yield* open(Brief, using(observed), journal)
    assert.equal(reads.length, 0)
    const expected = new Map<string, unknown>()
    const ask = Effect.fnUntraced(function* (change: string, count: number, result: number | "refused") {
      const input = { path: "cart.ts", change }
      const call = brief.client(change).operations.review(input)
      if (result === "refused") {
        assert((yield* Effect.flip(call)) instanceof Unavailable)
        expected.set(change, { _tag: "declined", reply: { _tag: "Unavailable" } })
      } else {
        const data = { ...input, ids: [result] }
        assert.deepEqual(yield* call, data)
        expected.set(change, [{ _tag: "event", name: "reported", data }])
      }
      assert.equal(reads.length, count)
      const blocked = variant === "checked" || variant === "mixed"
      assert.deepEqual(delivered, reads.filter((_, i) => !blocked || i !== 1))
      const log = yield* Effect.promise(() => journal.read('["Brief","log"]', 0))
      assert.equal(log._tag, "read")
      const rows = log.entries.map(e => JSON.parse(e.record).record)
      const messages = rows.filter(row => row._tag === "message")
      assert.deepEqual(rows.filter(row => row._tag === "applied").map(row => row.sourceId), messages.map(row => row.id))
      const answers = messages.filter(row => row.msg._tag === "step_ok" || row.msg._tag === "step_err")
      assert.deepEqual(answers.map(({ msg }) => [msg.cmd.id, msg.value?.events ?? msg.error]), [...expected])
    })
    yield* ask("first", 1, 7)
    id = variant === "extra" ? 10 : variant === "mixed" || variant === "parsed" ? "10" : 7.5
    const second = variant === "checked" || variant === "mixed" ? "refused" : 7
    yield* ask("changed", 2, second)
    const actualId = variant === "mixed" ? "10" : variant === "extra" || variant === "parsed" ? 10 : 7.5
    assert.deepEqual(reads[1], variant === "extra" ? [
      { id: 7, text: "cart.ts", color: "red" }, { id: 10, text: "login.ts", color: "blue" },
    ] : [{ id: 7, text: "cart.ts" }, { id: actualId, text: "login.ts" }])
    id = 11
    match = 8
    yield* ask("changed", 2, second)
    yield* ask("fresh", 3, 8)
  })).pipe(Effect.timeout("6 seconds"))))
}
