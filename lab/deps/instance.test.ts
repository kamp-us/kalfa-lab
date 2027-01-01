import assert from "node:assert/strict"
import test from "node:test"
import { Cause, Deferred, Effect, Exit, Fiber, Schema } from "effect"
import { Program } from "@kalfa/program"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Brief, using } from "../brief/Brief.ts"
import { Deps, DepsAt, inspect, inspectAt, Ref, type Facts, type Input } from "./Deps.ts"

const store = () => memoryJournal({ fenced: true })
const listed = (...links: string[]) => ({ _tag: "listed", links })
const denied = { _tag: "denied" }, missing = { _tag: "missing" }
const changes = ["same", "different", "renamed", "output", "local", "deny original", "deny successor", "forget original"] as const

function typeCheck(read: (ref: Ref) => Effect.Effect<Facts>) {
  const setup = inspectAt(read)
  const args: Parameters<typeof setup>[0]["args"] = {
    // @ts-expect-error the author's inferred args also reject a bare name
    process: "today",
  }
  return args
}

test("DepsAt requires a launch reference before setup can run", () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const calls: Ref[] = []
  const setup = inspectAt(ref => { calls.push(ref); return Effect.succeed({ kind: "missing" }) })
  for (const launch of [
    // @ts-expect-error DepsAt requires startup arguments
    open(DepsAt, setup, store()),
    // @ts-expect-error a display name is not a selected instance
    open(DepsAt, setup, store(), { process: "today" }),
  ]) {
    const result = yield* Effect.exit(launch)
    assert(Exit.isFailure(result))
    const error = Cause.squash(result.cause)
    assert(Schema.isSchemaError(error))
    assert.match(error.message, /process/)
    assert.deepEqual(calls, [])
  }
  const process = Ref.make(crypto.randomUUID())
  const deps = yield* open(DepsAt, setup, store(), { process })
  assert.deepEqual(calls, [process])
  assert.deepEqual(yield* deps.client().outputs.current, missing)
}))))

type Route = "argument" | "read"
type Target = { ref: Ref, read: Effect.Effect<Facts> }
const openDeps = (route: Route, selected: Target, lookup: (ref: Ref) => Effect.Effect<Facts>, pause = Effect.void) => {
  if (route === "read") return open(Deps, inspect(Effect.andThen(pause, selected.read)), store())
  const read = (ref: Ref) => Effect.andThen(pause, Effect.suspend(() => lookup(ref)))
  return open(DepsAt, inspectAt(read), store(), { process: selected.ref })
}

for (const route of ["argument", "read"] as const) {
  test(`${route}: list both external links around a local input`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const read = Effect.succeed<Facts>({ kind: "found", inputs: [
      { role: "source", from: { actor: "mine", output: "visible" } },
      { role: "config", from: "local" },
      { role: "book", from: { actor: "mine", output: "active" } },
    ] })
    const target = { ref: Ref.make(crypto.randomUUID()), read }
    const deps = yield* openDeps(route, target, ref => { assert.equal(ref, target.ref); return read })
    assert.deepEqual(yield* deps.client().outputs.current, listed("source ← @mine.visible", "book ← @mine.active"))
  }))))

  test(`${route}: the subject offers no operations or outputs`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const Quiet = Program.make("Quiet", { args: {}, operations: {}, outputs: {}, events: {} })
    const host = yield* open(Quiet, Quiet.implement(() => Effect.succeed({ operations: {}, outputs: {} })), store())
    const trace: string[] = []
    const target = { host, ref: Ref.make(crypto.randomUUID()), read: Effect.sync((): Facts => {
      trace.push("facts Quiet")
      return { kind: "found", inputs: [] }
    }) }
    const deps = yield* openDeps(route, target, ref => {
      assert.equal(ref, target.ref)
      trace.push("lookup Quiet")
      return target.read
    })
    assert.deepEqual(target.host.client(), { operations: {}, outputs: {} })
    assert.deepEqual(trace, [])
    assert.deepEqual(yield* deps.client().outputs.current, listed())
    assert.deepEqual(trace, route === "argument" ? ["lookup Quiet", "facts Quiet"] : ["facts Quiet"])
  }))))
}

for (const keep of ["argument", "read"] as const) for (const first of ["A", "B"]) for (const change of changes) {
  test(`${keep}: ${first} held, ${change}`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const trace: string[] = []
    const start = Effect.fnUntraced(function* (id: string, actor: "mine" | "other" | "local", role: string, output: string) {
      const input: Input = actor === "local" ? { role, from: "local" }
        : { role, from: { actor, output } }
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
    const output = change === "output" ? "visible" : "active"
    const launch = (id: string) => first === id
      ? start(id, "mine", "book", "active") : start(id, alternative, role, output)
    const a = yield* launch("A")
    const b = yield* launch("B")
    const [original, next] = first === "A" ? [a, b] : [b, a]
    const second = first === "A" ? "B" : "A"
    const launches = new Map([[a.ref, a.read], [b.ref, b.read]])
    let today = original
    const resolve = () => { trace.push("resolve today"); return today }
    const lookups: Ref[] = []
    const lookup = (ref: Ref) => {
      lookups.push(ref)
      return launches.get(ref) ?? Effect.succeed<Facts>({ kind: "missing" })
    }
    const select = (pause: Effect.Effect<void>) => openDeps(keep, resolve(), lookup, pause)
    const check = (...expected: string[]) => assert.deepEqual(trace.splice(0), expected)
    const waiting = yield* Deferred.make<void>(), release = yield* Deferred.make<void>()
    const pause = Effect.andThen(Deferred.succeed(waiting, undefined), Deferred.await(release))
    const held = (yield* select(pause)).client().outputs.current
    const pending = yield* Effect.forkChild(held, { startImmediately: true })
    yield* Deferred.await(waiting)
    check("resolve today")
    assert.deepEqual(lookups, [])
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

    const fresh = (yield* select(Effect.void)).client().outputs.current
    check("resolve today")
    const nextLinks = change === "different" ? listed("book ← @other.active")
      : change === "renamed" ? listed("source ← @mine.active")
      : change === "output" ? listed("book ← @mine.visible") : change === "local" ? listed() : mine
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
    const old = original.ref, current = next.ref
    assert.deepEqual(lookups, keep === "argument"
      ? [old, current, old, old, old, old, current, current, current, current] : [])
    // Prove both notebook recorders work, after all inspections.
    for (const [instance, id, book] of [[original, first, "mine"], [next, second, alternative]] as const) {
      const scan = { path: "cart.ts", change: "c1" }
      assert.deepEqual(yield* instance.host.client("c1").operations.review(scan), { ...scan, ids: [7] })
      check(`notebook ${id} ${book}`)
    }
  })).pipe(Effect.timeout("6 seconds"))))
}
