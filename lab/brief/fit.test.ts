import assert from "node:assert/strict"
import test from "node:test"
import { Effect, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { Brief, type Reader, Rows, Unavailable, using } from "./Brief.ts"

// Each author declares an output called active. None imports the consumer's schema.
const numbers = Schema.Array(Schema.Struct({ id: Schema.Number, text: Schema.String }))
const integers = Schema.Array(Schema.Struct({ text: Schema.String, id: Schema.Int, color: Schema.String }))
const strings = Schema.Array(Schema.Struct({ id: Schema.String, text: Schema.String }))
const book = <S extends Schema.Codec<unknown, unknown>>(active: S) => Program.make("Book", {
  args: {}, operations: {}, events: {}, outputs: { active },
})
const Wide = book(numbers), Extra = book(integers), Text = book(strings)

function typeChecks(wide: Program.Client<typeof Wide>, extra: Program.Client<typeof Extra>, text: Program.Client<typeof Text>) {
  using(wide.outputs.active) // number, including 7.5
  using(extra.outputs.active)
  // @ts-expect-error a string ID isn't a number
  using(text.outputs.active)
}

const checked = (active: Effect.Effect<unknown>): Reader => Effect.gen(function* () {
  const rows = yield* active
  if (!Schema.is(Rows)(rows)) return yield* new Unavailable()
  return rows
})

const store = () => memoryJournal({ fenced: true })
for (const variant of ["direct", "checked", "extra"] as const) {
  test(`active: ${variant}`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    let reads = 0, id = 9
    const active = Effect.sync(() => {
      reads++
      return [
        { id: 7, text: "cart.ts", color: "red" },
        { id, text: "login.ts", color: "blue" },
      ]
    })
    const host = variant === "extra"
      ? yield* open(Extra, Extra.implement(() => Effect.succeed({ operations: {}, outputs: { active } })), store())
      : yield* open(Wide, Wide.implement(() => Effect.succeed({ operations: {}, outputs: { active } })), store())
    const output = host.client().outputs.active
    const journal = store()
    const reader = variant === "direct" ? output : checked(output)
    const brief = yield* open(Brief, using(reader), journal)
    assert.equal(reads, 0)
    const expected = new Map<string, unknown>()
    const ask = Effect.fnUntraced(function* (change: string, count: number, refused = false) {
      const input = { path: "cart.ts", change }
      const call = brief.client(change).operations.review(input)
      if (refused) {
        assert((yield* Effect.flip(call)) instanceof Unavailable)
        expected.set(change, { _tag: "declined", reply: { _tag: "Unavailable" } })
      } else {
        const data = { ...input, ids: [7] }
        assert.deepEqual(yield* call, data)
        expected.set(change, [{ _tag: "event", name: "reported", data }])
      }
      assert.equal(reads, count)
      const log = yield* Effect.promise(() => journal.read('["Brief","log"]', 0))
      assert.equal(log._tag, "read")
      const rows = log.entries.map(e => JSON.parse(e.record).record)
      const messages = rows.filter(row => row._tag === "message")
      assert.deepEqual(rows.filter(row => row._tag === "applied").map(row => row.sourceId), messages.map(row => row.id))
      const answers = messages.filter(row => row.msg._tag === "step_ok" || row.msg._tag === "step_err")
      assert.deepEqual(answers.map(({ msg }) => [msg.cmd.id, msg.value?.events ?? msg.error]), [...expected])
    })
    yield* ask("first", 1)
    id = variant === "extra" ? 10 : 7.5
    yield* ask("changed", 2, variant === "checked")
    id = 11
    yield* ask("changed", 2, variant === "checked")
    yield* ask("fresh", 3)
  })).pipe(Effect.timeout("6 seconds"))))
}
