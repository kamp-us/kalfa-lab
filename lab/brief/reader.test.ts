import assert from "node:assert/strict"
import test from "node:test"
import { isDeepStrictEqual as equal } from "node:util"
import { type Bind, controls } from "./controls.ts"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Effect, type Scope } from "effect"
import { Notes, NotesLive } from "../../examples/notes/whole/Notes.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { Brief, type Reader, Unavailable, using } from "./Brief.ts"

const run = <A, E>(work: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(work).pipe(Effect.timeout("6 seconds")))
const store = () => memoryJournal({ fenced: true })
const path = "src/cart.ts"
const texts = ["check src/cart.ts", "only src/login.ts", "again: check src/cart.ts"]

// Record at the output handler, not where the caller thinks it sent the read.
const notebook = Effect.fn(function* (name: string, visits: string[]) {
  const counted = Notes.implement(env => Effect.map(NotesLive(env), live => ({
    ...live, outputs: {
      ...live.outputs,
      active: Effect.suspend(() => {
        visits.push(name)
        return live.outputs.active
      }),
    },
  })))
  const host = yield* open(Notes, counted, store()).pipe(
    Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => "dark"),
  )
  const { operations, outputs } = host.client()
  for (const text of texts) yield* operations.save({ text })
  return { active: outputs.active, archive: (id: number) => operations.archive({ id }) }
})

const brief = Effect.fn(function* (active: Reader) {
  const journal = store()
  const host = yield* open(Brief, using(active), journal)
  const events = Effect.promise(async () => {
    const log = await journal.read('["Brief","log"]', 0)
    assert.equal(log._tag, "read")
    const rows = log.entries.map(entry => JSON.parse(entry.record).record)
    const messages = rows.filter(row => row._tag === "message")
    assert.deepEqual(rows.filter(row => row._tag === "applied").map(row => row.sourceId), messages.map(row => row.id))
    return messages.flatMap(row => row.msg.value?.events ?? [])
  })
  const review = (change: string) => host.client(change).operations.review({ path, change })
  return { review, events }
})

const event = (change: string, ids: number[]) => ({
  _tag: "event", name: "reported", data: { path, change, ids },
})

// Both checks see the same run. Record the first difference without stopping the other check.
const compare = Effect.fn(function* (first: "A" | "B", bind: Bind) {
  const visits: string[] = []
  const a = yield* notebook("A", visits)
  const b = yield* notebook("B", visits)
  const second = first === "A" ? "B" : "A"
  const [left, right] = first === "A" ? [a, b] : [b, a]
  const [leftReader, rightReader] = bind(left.active, right.active)
  const jobs = { one: yield* brief(leftReader), two: yield* brief(rightReader) }
  const events: Record<keyof typeof jobs, ReturnType<typeof event>[]> = { one: [], two: [] }
  const expectedVisits: string[] = []
  const miss: { reports?: string, visits?: string } = {}
  if (visits.length) miss.visits = "setup"
  const scan = Effect.fn(function* (who: keyof typeof jobs, change: string, ids: number[], repeat = false) {
    const expected = event(change, ids)
    if (!repeat) {
      events[who].push(expected)
      expectedVisits.push(who === "one" ? first : second)
    }
    const reply = yield* jobs[who].review(change)
    const seen = { one: yield* jobs.one.events, two: yield* jobs.two.events }
    const step = `${who}/${change}${repeat ? " again" : ""}`
    if (!equal(reply, expected.data) || !equal(seen, events)) miss.reports ??= step
    if (!equal(visits, expectedVisits)) miss.visits ??= step
  })
  yield* scan("one", "c1", [7, 9])
  yield* scan("two", "c1", [7, 9])
  yield* left.archive(7)
  yield* scan("one", "c1", [7, 9], true)
  yield* scan("one", "c2", [9])
  yield* scan("two", "c2", [7, 9])
  const initial = { ...miss }
  // Same length again, now with opposite answers. A shared cache can't tell them apart.
  yield* right.archive(9)
  yield* scan("two", "c3", [7])
  yield* scan("one", "c3", [9])
  return { initial, extended: miss }
})

for (const first of ["A", "B"] as const) {
  test(`two live readers, ${first} first`, async () => {
    assert.deepEqual(await run(compare(first, (a, b) => [a, b])), { initial: {}, extended: {} })
  })
  for (const { name, bind, initial, extended } of controls) {
    test(`${name}, ${first} first`, async () => {
      assert.deepEqual(await run(compare(first, bind)), { initial, extended })
    })
  }
}

test("an independent map reader works without a Notes client", () => run(Effect.gen(function* () {
  const files = new Map(texts.map((text, index) => [index + 7, text]))
  const job = yield* brief(Effect.sync(() => Array.from(files, ([id, text]) => ({ id, text }))))
  assert.deepEqual(yield* job.review("c1"), event("c1", [7, 9]).data)
  files.delete(7)
  assert.deepEqual(yield* job.review("c2"), event("c2", [9]).data)
  assert.deepEqual(yield* job.events, [event("c1", [7, 9]), event("c2", [9])])
})))

test("a refused read isn't an empty book, even on retry", () => run(Effect.gen(function* () {
  let allowed = false, checks = 0
  const job = yield* brief(Effect.suspend(() => {
    checks++
    return allowed ? Effect.succeed([]) : Effect.fail(new Unavailable())
  }))
  assert((yield* Effect.flip(job.review("c1"))) instanceof Unavailable)
  allowed = true
  assert((yield* Effect.flip(job.review("c1"))) instanceof Unavailable)
  assert.deepEqual(yield* job.events, [])
  assert.equal(checks, 1)
  assert.deepEqual(yield* job.review("c2"), event("c2", []).data)
  assert.deepEqual(yield* job.events, [event("c2", [])])
  assert.equal(checks, 2)
})))
