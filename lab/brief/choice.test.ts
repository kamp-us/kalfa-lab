import assert from "node:assert/strict"
import test from "node:test"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { memoryJournal } from "@kampus/tea/mem"
import { Effect, Schema } from "effect"
import { Brief, type Reader, Rows, Unavailable, using } from "./Brief.ts"

// Already resolved by the test. No parsing, registry or special meaning for `using`.
const book = (id: Schema.Number) => Program.make("Book", {
  args: {}, operations: {}, events: {},
  outputs: { active: Schema.Array(Schema.Struct({ id, text: Schema.String })) },
})
const known = book(Schema.Int.check(Schema.isGreaterThan(0)))
const rebuilt = book(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)))
const loose = book(Schema.Number.check(Schema.isBetween({ minimum: 1, maximum: 99 })))
const quarter = book(Schema.Number.check(Schema.makeFilter(n => Schema.is(Schema.Int)(n) || n === 8.25)))

type Book = ReturnType<typeof book>
type Selection = {
  readonly job: string, readonly name: string, readonly provider: Book, readonly live: Program.Setup<Book>
}
function inspect(selection: Selection) {
  const { job, name, provider } = selection
  const path = `${job}.book ← @${name}.active`
  const id = provider.outputs.active.value.fields.id
  const required = Rows.value.fields.id
  if (required.ast.checks?.every(check => id.ast.checks?.includes(check))) {
    return { kind: "ready", selection, message: `${path}: integer IDs confirmed.` } as const
  }
  // One counterexample, never a compatibility proof. No notebook data is read.
  if (Schema.is(id)(8.5) && !Schema.is(required)(8.5)) {
    return { kind: "mismatch", selection,
      message: `${path}: Brief needs integer IDs. This output allows 8.5. Choose another notebook.` } as const
  }
  return { kind: "unknown", selection,
    message: `${path}: Can't verify integer IDs. Choose another notebook or check each read. A bad list will fail the review.` } as const
}

type Unknown = Extract<ReturnType<typeof inspect>, { kind: "unknown" }>
const checkEach = (active: Reader): Reader => Effect.flatMap(active, rows =>
  Schema.is(Rows)(rows) ? Effect.succeed(rows) : Effect.fail(new Unavailable()))
const store = () => memoryJournal({ fenced: true })

for (const first of ["one", "two"]) for (const choice of ["rebuilt", "quarter", "switch", "switch unknown"] as const) {
  test(`${first} initially selects @mine: ${choice}`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const second = first === "one" ? "two" : "one"
    const setups: string[] = [], visits: unknown[] = [], delivered: unknown[] = []
    const journal = store()
    const cart = { id: 7, text: "cart.ts" }, login = { id: 8, text: "login.ts" }
    let rows = [cart, login]
    // Record at the provider, without using the name that the diagnostic prints.
    const notebook = (provider: Book, witness: string) => ({
      provider, live: provider.implement(() => {
        setups.push(witness)
        const active = Effect.sync(() => {
          visits.push([witness, structuredClone(rows)])
          return rows
        })
        return Effect.succeed({ operations: {}, outputs: { active } })
      }),
    })
    const mine = notebook(choice === "quarter" ? quarter : rebuilt, "A")
    const personal = notebook(known, "B")
    const initial = inspect({ job: first, name: "mine", ...mine })
    const other = inspect({ job: second, name: "other", ...notebook(loose, "C") })
    assert(initial.kind === "unknown" && other.kind === "mismatch")
    const reason = "Can't verify integer IDs. Choose another notebook or check each read. A bad list will fail the review."
    const conflict = "Brief needs integer IDs. This output allows 8.5. Choose another notebook."
    assert.equal(initial.message, `${first}.book ← @mine.active: ${reason}`)
    assert.equal(other.message, `${second}.book ← @other.active: ${conflict}`)

    const generic = (decision: ReturnType<typeof inspect>) => decision.kind === "ready"
      ? "Ready" : "Can't verify integer IDs."
    assert.equal(generic(initial), generic(other))
    const launch = Effect.fnUntraced(function* (
      decision: ReturnType<typeof inspect>, consent?: Unknown, log = journal,
    ) {
      if (decision.kind === "mismatch") return undefined
      if (decision.kind === "unknown" && consent !== decision) return undefined
      if (decision.kind === "ready" && consent) return undefined
      const { job, provider, live } = decision.selection
      const host = yield* open(provider, live, store())
      const output = host.client().outputs.active
      const reader = decision.kind === "unknown" ? checkEach(output) : output
      return yield* open(Brief, env => {
        setups.push(job)
        return using(Effect.tap(reader, list => Effect.sync(() => { delivered.push(structuredClone(list)) })))(env)
      }, log)
    })
    assert.equal(yield* launch(initial), undefined)
    assert.equal(yield* launch(other), undefined)
    // Move @mine to the other job. The old answer to the prompt must not follow either name.
    const moved = inspect({ ...initial.selection, job: second })
    const swapped = inspect({ ...other.selection, job: first })
    assert(moved.kind === "unknown" && swapped.kind === "mismatch")
    assert.equal(moved.message, `${second}.book ← @mine.active: ${reason}`)
    assert.equal(swapped.message, `${first}.book ← @other.active: ${conflict}`)
    assert.equal(yield* launch(swapped, initial), undefined)
    assert.equal(yield* launch(moved, initial), undefined)
    // Same job and same message, but someone else now supplies @mine.
    const newHolder = inspect({ job: first, name: "mine", ...notebook(rebuilt, "D") })
    assert.equal(newHolder.message, initial.message)
    assert.equal(yield* launch(newHolder, initial), undefined)
    // Either message offers a switch. Only the unknown offers a check on each read.
    const job = choice === "switch" ? first : second
    const switching = choice === "switch" || choice === "switch unknown"
    const replacement = inspect({ job, name: "personal", ...personal })
    assert.equal(yield* launch(replacement, initial), undefined)
    assert.deepEqual([setups, visits, delivered], [[], [], []])

    assert.equal(replacement.message, `${job}.book ← @personal.active: integer IDs confirmed.`)
    const brief = switching ? yield* launch(replacement) : yield* launch(moved, moved)
    const source = switching ? "B" : "A"
    assert(brief)
    assert.deepEqual([setups, visits, delivered], [[source, job], [], []])
    const expected = new Map<string, unknown>()
    const review = Effect.fnUntraced(function* (change: string, result: number | "refused") {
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
      assert.deepEqual(setups, [source, job])
      const log = yield* Effect.promise(() => journal.read('["Brief","log"]', 0))
      assert.equal(log._tag, "read")
      const records = log.entries.map(e => JSON.parse(e.record).record)
      const messages = records.filter(r => r._tag === "message")
      assert.deepEqual(records.filter(r => r._tag === "applied").map(r => r.sourceId), messages.map(r => r.id))
      const answers = messages.filter(r => r.msg._tag === "step_ok" || r.msg._tag === "step_err")
      assert.deepEqual(answers.map(({ msg }) => [msg.cmd.id, msg.value?.events ?? msg.error]), [...expected])
    })
    const start = [cart, login]
    yield* review("first", 7)
    // Consent for one launch is not a default for the next, even with the same reader.
    const denied = Effect.fnUntraced(function* (attempt: ReturnType<typeof inspect>, consent?: Unknown) {
      assert.equal(yield* launch(attempt, consent), undefined, attempt.message)
      assert.deepEqual(setups, [source, job])
      assert.deepEqual(visits, [[source, start]])
      assert.deepEqual(delivered, [start])
    })
    const guest = notebook(quarter, "E")
    const successor = notebook(mine.provider, "F")
    for (const [sameBook, mismatch] of [[initial, swapped], [moved, other]] as const) {
      const target = sameBook.selection.job
      const alternatives: ReturnType<typeof inspect>[] = [
        inspect({ job: target, name: "guest", ...guest }),
        inspect({ ...newHolder.selection, job: target }),
        inspect({ job: target, name: "mine", ...successor }),
        sameBook,
        inspect({ ...sameBook.selection }), // same selection, newly asked question
        inspect({ job: target, name: "alias", ...mine }),
      ]
      for (const attempt of alternatives) {
        assert.equal(attempt.kind, "unknown")
        yield* denied(attempt)
        if (attempt !== moved) yield* denied(attempt, moved)
      }
      yield* denied(mismatch)
      yield* denied(mismatch, moved)
    }
    const bad = choice === "quarter"
    rows = bad ? [cart, { ...login, id: 8.25 }] : [cart]
    const seen = [[source, start], [source, bad ? [cart, { ...login, id: 8.25 }] : [cart]]]
    const received = bad ? [start] : [start, [cart]]
    yield* review("second", bad ? "refused" : 7)
    assert.deepEqual([visits, delivered], [seen, received])
    rows = [{ id: 9, text: "cart.ts" }]
    yield* review("second", bad ? "refused" : 7)
    assert.deepEqual([visits, delivered], [seen, received])
    yield* review("fresh", 9)
    const final = [{ id: 9, text: "cart.ts" }]
    assert.deepEqual(visits, [...seen, [source, final]])
    assert.deepEqual(delivered, [...received, final])

    // A fresh choice for the original job still works. Use a separate Brief journal.
    rows = [{ id: 10, text: "cart.ts" }]
    const again = yield* launch(initial, initial, store())
    assert(again)
    assert.deepEqual(setups, [source, job, "A", first])
    assert.deepEqual(visits, [...seen, [source, final]])
    const input = { path: "cart.ts", change: "fresh" }
    assert.deepEqual(yield* again.client("fresh").operations.review(input), { ...input, ids: [10] })
    const latest = [{ id: 10, text: "cart.ts" }]
    assert.deepEqual(setups, [source, job, "A", first])
    assert.deepEqual(visits, [...seen, [source, final], ["A", latest]])
    assert.deepEqual(delivered, [...received, final, latest])
  })).pipe(Effect.timeout("6 seconds"))))
}
