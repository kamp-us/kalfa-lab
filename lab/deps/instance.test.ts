import assert from "node:assert/strict"
import test from "node:test"
import { Cause, Deferred, Effect, Exit, Fiber } from "effect"
import { Program } from "@kalfa/program"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Brief, using } from "../brief/Brief.ts"
import { Deps, DepsAt, inspect, inspectAt, Ref, type Facts, type Input } from "./Deps.ts"

const store = () => memoryJournal({ fenced: true })
const listed = (...links: string[]) => ({ _tag: "listed", links })
const denied = { _tag: "denied" }, missing = { _tag: "missing" }
const changes = ["same", "different", "renamed", "local", "deny original", "deny successor", "forget original"] as const

// The packed host can't pass args. Supply them explicitly in a test-only setup.
const adapt = (process: Ref, read: (ref: Ref) => Effect.Effect<Facts>) => {
  const setup = inspectAt(read)
  return Deps.implement(({ emit }) => setup({ args: { process }, emit }))
}

function typeCheck(read: (ref: Ref) => Effect.Effect<Facts>) {
  // @ts-expect-error a display name is not a selected instance
  adapt("today", read)
}

test("a typed argument isn't a working Lab launch", () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  let calls = 0
  const setup = inspectAt(() => { calls++; return Effect.succeed({ kind: "missing" }) })
  const result = yield* Effect.exit(open(DepsAt, setup, store()))
  assert(Exit.isFailure(result))
  const error = Cause.squash(result.cause)
  assert(error instanceof Error)
  assert.equal(error.message, "Only argument-free programs in this lab")
  assert.equal(calls, 0)
}))))

type Route = "argument" | "read"
type Target = { ref: Ref, read: Effect.Effect<Facts> }
const supply = (route: Route, selected: Target, launches: ReadonlyMap<Ref, Effect.Effect<Facts>>, pause = Effect.void) => {
  if (route === "read") return inspect(Effect.andThen(pause, selected.read))
  return adapt(selected.ref, ref => Effect.andThen(pause, Effect.suspend(() =>
    launches.get(ref) ?? Effect.succeed<Facts>({ kind: "missing" }))))
}

for (const route of ["argument", "read"] as const) {
  test(`${route}: the subject offers no operations or outputs`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const Quiet = Program.make("Quiet", { args: {}, operations: {}, outputs: {}, events: {} })
    const host = yield* open(Quiet, Quiet.implement(() => Effect.succeed({ operations: {}, outputs: {} })), store())
    const trace: string[] = []
    const target = { host, ref: Ref.make(crypto.randomUUID()), read: Effect.sync((): Facts => {
      trace.push("facts Quiet")
      return { kind: "found", inputs: [] }
    }) }
    const setup = supply(route, target, new Map([[target.ref, target.read]]))
    const deps = yield* open(Deps, setup, store())
    assert.deepEqual(target.host.client(), { operations: {}, outputs: {} })
    assert.deepEqual(trace, [])
    assert.deepEqual(yield* deps.client().outputs.current, listed())
    assert.deepEqual(trace, ["facts Quiet"])
  }))))
}

for (const keep of ["argument", "read"] as const) for (const first of ["A", "B"]) for (const change of changes) {
  test(`${keep}: ${first} held, ${change}`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const trace: string[] = []
    const start = Effect.fnUntraced(function* (id: string, actor: "mine" | "other" | "local", role: string) {
      const input: Input = actor === "local" ? { role, from: "local" }
        : { role, from: { actor, output: "active" } }
      const reader = Effect.sync(() => {
        trace.push(`notebook ${id} ${actor}`)
        return [{ id: 7, text: "cart.ts" }]
      })
      const host = yield* open(Brief, using(reader), store())
      // The fixture records the link at launch. No inspection of JavaScript closures.
      let allowed = true
      let inputs: readonly Input[] | undefined = [input]
      const read = Effect.sync((): Facts => {
        trace.push(`check ${id}`)
        if (!allowed) return { kind: "denied" }
        trace.push(`facts ${id}`)
        return inputs ? { kind: "found", inputs } : { kind: "missing" }
      })
      return { ref: Ref.make(crypto.randomUUID()), host, read, deny: () => { allowed = false }, allow: () => { allowed = true },
        forget: () => { inputs = undefined } }
    })
    const alternative = change === "different" ? "other" : change === "local" ? "local" : "mine"
    const role = change === "renamed" ? "source" : "book"
    const a = yield* start("A", first === "A" ? "mine" : alternative, first === "A" ? "book" : role)
    const b = yield* start("B", first === "B" ? "mine" : alternative, first === "B" ? "book" : role)
    const [original, next] = first === "A" ? [a, b] : [b, a]
    const second = first === "A" ? "B" : "A"
    const launches = new Map([[a.ref, a.read], [b.ref, b.read]])
    let today = original
    const resolve = () => { trace.push("resolve today"); return today }
    const select = (pause: Effect.Effect<void>) => supply(keep, resolve(), launches, pause)
    const check = (...expected: string[]) => assert.deepEqual(trace.splice(0), expected)
    const waiting = yield* Deferred.make<void>(), release = yield* Deferred.make<void>()
    const pause = Effect.andThen(Deferred.succeed(waiting, undefined), Deferred.await(release))
    const held = (yield* open(Deps, select(pause), store())).client().outputs.current
    const pending = yield* Effect.forkChild(held, { startImmediately: true })
    yield* Deferred.await(waiting)
    check("resolve today")
    today = next
    if (change === "deny original") original.deny()
    if (change === "deny successor") next.deny()
    if (change === "forget original") original.forget()
    check()
    yield* Deferred.succeed(release, undefined)
    const mine = listed("book ← @mine.active")
    const expected = change === "deny original" ? denied : change === "forget original" ? missing : mine
    const visits = (id: string, blocked: boolean) => blocked ? [`check ${id}`] : [`check ${id}`, `facts ${id}`]
    assert.deepEqual(yield* Fiber.join(pending), expected)
    check(...visits(first, change === "deny original"))

    const fresh = (yield* open(Deps, select(Effect.void), store())).client().outputs.current
    check("resolve today")
    const nextLinks = change === "different" ? listed("book ← @other.active")
      : change === "renamed" ? listed("source ← @mine.active") : change === "local" ? listed() : mine
    const other = change === "deny successor" ? denied : nextLinks
    assert.deepEqual(yield* fresh, other)
    check(...visits(second, change === "deny successor"))
    // A second selection cannot overwrite the earlier one. Recheck access on each read.
    assert.deepEqual(yield* held, expected)
    check(...visits(first, change === "deny original"))
    original.deny()
    assert.deepEqual(yield* held, denied)
    check(`check ${first}`)
    original.allow()
    assert.deepEqual(yield* held, change === "forget original" ? missing : mine)
    check(`check ${first}`, `facts ${first}`)
    original.forget()
    assert.deepEqual(yield* held, missing)
    check(`check ${first}`, `facts ${first}`)
    assert.deepEqual(yield* fresh, other)
    check(...visits(second, change === "deny successor"))
    // The current holder can also lose access or facts, even when the name stays put.
    next.deny()
    assert.deepEqual(yield* fresh, denied)
    check(`check ${second}`)
    next.allow()
    assert.deepEqual(yield* fresh, nextLinks)
    check(`check ${second}`, `facts ${second}`)
    next.forget()
    assert.deepEqual(yield* fresh, missing)
    check(`check ${second}`, `facts ${second}`)
    // Prove both notebook recorders work, after all inspections.
    for (const [instance, id, book] of [[original, first, "mine"], [next, second, alternative]] as const) {
      const scan = { path: "cart.ts", change: "c1" }
      assert.deepEqual(yield* instance.host.client("c1").operations.review(scan), { ...scan, ids: [7] })
      check(`notebook ${id} ${book}`)
    }
  })).pipe(Effect.timeout("6 seconds"))))
}
