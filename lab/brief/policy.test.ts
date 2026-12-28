import assert from "node:assert/strict"
import test from "node:test"
import { Effect, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "../../examples/notes/whole/Notes.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { Brief, type Reader, Rows, Unavailable, using } from "./Brief.ts"

const Numeric = Program.make("Book", {
  args: {}, operations: {}, events: {},
  outputs: { active: Schema.Array(Schema.Struct({ id: Schema.Number, text: Schema.String })) },
})
const Other = Program.make("Book", {
  args: {}, operations: {}, events: {},
  outputs: { active: Schema.Array(Schema.Struct({ text: Schema.String, id: Schema.Int })) },
})
const policies = ["before", "each", "first only", "silently filter"] as const
type Policy = typeof policies[number]
type Offer = typeof Notes.outputs.active | typeof Numeric.outputs.active | typeof Other.outputs.active

// Closed comparison: all three are arrays of structs with required text and numeric id.
// Test the two concrete id schemas, not arbitrary Effect schemas or samples.
function prepare(policy: Policy, offer: Offer) {
  if (policy === "before" && offer.value.fields.id !== Schema.Int) return undefined
  return (active: Reader): Reader => {
    if (policy === "before") return active
    if (policy === "silently filter") return Effect.map(active, rows => rows.filter(Schema.is(Rows.value)))
    let seen = false
    return Effect.flatMap(active, rows => {
      if (policy === "first only" && seen) return Effect.succeed(rows)
      seen = true
      return Schema.is(Rows)(rows) ? Effect.succeed(rows) : Effect.fail(new Unavailable())
    })
  }
}

function typeCheck(text: Effect.Effect<readonly { id: string, text: string }[]>) {
  const read = prepare("each", Numeric.outputs.active)
  if (!read) return
  // @ts-expect-error a value check must not widen the typed caller to accept string IDs
  using(read(text))
}

const store = () => memoryJournal({ fenced: true })
const cart = { id: 7, text: "cart.ts" }, login = { id: 8, text: "login.ts" }
const initial = [cart, login], removed = [cart], broken = [cart, { ...login, id: 8.5 }]
const repaired = [{ id: 9, text: "cart.ts" }]
const late = [...repaired, { ...login, id: 8.5 }]
const providers = { Notes, independent: Other, removal: Numeric, fraction: Numeric, later: Numeric }

for (const policy of policies) for (const source of ["Notes", "independent", "removal", "fraction", "later"] as const) {
  test(`${policy}: ${source}`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const visits: unknown[] = [], delivered: unknown[] = [], starts: string[] = []
    const journal = store()
    // Keep the provider's visits separate from the rows that reach Brief.
    const history = Effect.promise(async () => {
      const log = await journal.read('["Brief","log"]', 0)
      assert.equal(log._tag, "read")
      return log.entries.map(e => JSON.parse(e.record).record)
    })
    const record = (value: unknown) => Effect.sync(() => { visits.push(structuredClone(value)) })
    let rows = initial
    const start = Effect.fnUntraced(function* () {
      if (source === "Notes") {
        const host = yield* open(Notes, env => {
          starts.push("provider")
          return Effect.map(NotesLive(env), live => ({
            ...live, outputs: { ...live.outputs, active: Effect.tap(live.outputs.active, record) },
          }))
        }, store()).pipe(
          Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => "dark"),
        )
        const { operations, outputs } = host.client()
        yield* operations.save({ text: cart.text })
        yield* operations.save({ text: login.text })
        return {
          active: outputs.active,
          change: operations.archive({ id: 8 }),
          advance: Effect.andThen(operations.archive({ id: 7 }), operations.save({ text: cart.text })),
        }
      }
      const Book = providers[source]
      const active = Effect.tap(Effect.sync(() => rows), record)
      const host = yield* open(Book, Book.implement(() => {
        starts.push("provider")
        return Effect.succeed({ operations: {}, outputs: { active } })
      }), store())
      return {
        active: host.client().outputs.active,
        change: Effect.sync(() => { rows = source === "fraction" ? broken : removed }),
        advance: Effect.sync(() => { rows = source === "later" ? late : repaired }),
      }
    })
    const launch = Effect.gen(function* () {
      const read = prepare(policy, providers[source].outputs.active)
      if (!read) return undefined
      const book = yield* start()
      const reader = Effect.tap(read(book.active), value => Effect.sync(() => { delivered.push(structuredClone(value)) }))
      const brief = yield* open(Brief, env => {
        starts.push("Brief")
        return using(reader)(env)
      }, journal)
      return { book, brief }
    })
    const job = yield* launch
    if (policy === "before" && (source === "removal" || source === "fraction" || source === "later")) {
      assert.equal(job, undefined)
      assert.deepEqual([starts, visits, delivered, yield* history], [[], [], [], []])
      return
    }
    assert(job)
    const { book, brief } = job
    assert.deepEqual([starts, visits, delivered], [["provider", "Brief"], [], []])

    const reports = new Map<string, unknown>()
    const ask = Effect.fnUntraced(function* (change: string, result: number | "refused") {
      const input = { path: cart.text, change }
      const call = brief.client(change).operations.review(input)
      if (result === "refused") {
        assert((yield* Effect.flip(call)) instanceof Unavailable)
        reports.set(change, { _tag: "declined", reply: { _tag: "Unavailable" } })
      } else {
        const data = { ...input, ids: [result] }
        assert.deepEqual(yield* call, data)
        reports.set(change, [{ _tag: "event", name: "reported", data }])
      }
      const records = yield* history
      const messages = records.filter(r => r._tag === "message")
      assert.deepEqual(records.filter(r => r._tag === "applied").map(r => r.sourceId), messages.map(r => r.id))
      const answers = messages.filter(r => r.msg._tag === "step_ok" || r.msg._tag === "step_err")
      assert.deepEqual(answers.map(({ msg }) => [msg.cmd.id, msg.value?.events ?? msg.error]), [...reports])
    })
    yield* ask("one", 7)
    assert.deepEqual([visits, delivered], [[initial], [initial]])
    yield* book.change
    const bad = source === "fraction", refused = bad && policy === "each"
    const seen = [initial, bad ? broken : removed]
    const received = refused ? [initial] : [initial, bad && policy === "first only" ? broken : removed]
    yield* ask("two", refused ? "refused" : 7)
    assert.deepEqual([visits, delivered], [seen, received])
    yield* book.advance
    yield* ask("two", refused ? "refused" : 7)
    assert.deepEqual([visits, delivered], [seen, received])
    const later = source === "later", stop = later && policy === "each"
    yield* ask("three", stop ? "refused" : 9)
    assert.deepEqual(visits, [...seen, later ? late : repaired])
    const last = later && policy === "first only" ? late : repaired
    assert.deepEqual(delivered, stop ? received : [...received, last])
  })).pipe(Effect.timeout("6 seconds"))))
}
