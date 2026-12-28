import assert from "node:assert/strict"
import test from "node:test"
import { Deferred, Effect, Fiber } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Brief, using } from "../brief/Brief.ts"
import { Deps, inspect, type Facts, type Input } from "./Deps.ts"

const store = () => memoryJournal({ fenced: true })
const listed = (...links: string[]) => ({ _tag: "listed", links })
const denied = { _tag: "denied" }, missing = { _tag: "missing" }
const changes = ["same", "different", "local", "deny original", "deny successor", "forget original"] as const

for (const keep of ["host", "read"] as const) for (const first of ["A", "B"]) for (const change of changes) {
  test(`${keep}: ${first} held, ${change}`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const trace: string[] = []
    const start = Effect.fnUntraced(function* (id: string, actor: "mine" | "other" | "local") {
      const input: Input = actor === "local" ? { role: "book", from: "local" }
        : { role: "book", from: { actor, output: "active" } }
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
      return { host, read, deny: () => { allowed = false }, allow: () => { allowed = true },
        forget: () => { inputs = undefined } }
    })
    const alternative = change === "different" ? "other" : change === "local" ? "local" : "mine"
    const a = yield* start("A", first === "A" ? "mine" : alternative)
    const b = yield* start("B", first === "B" ? "mine" : alternative)
    const [original, next] = first === "A" ? [a, b] : [b, a]
    const second = first === "A" ? "B" : "A"
    const launches = new Map([[a.host, a.read], [b.host, b.read]])
    let today = original.host
    const resolve = () => { trace.push("resolve today"); return today }
    const select = () => {
      const selected = resolve()
      // Two ways to keep a target without handing Deps the ability to operate Brief.
      const read = keep === "host" ? Effect.suspend(() => launches.get(selected)!) : launches.get(selected)!
      return read
    }
    const check = (...expected: string[]) => assert.deepEqual(trace.splice(0), expected)
    const waiting = yield* Deferred.make<void>(), release = yield* Deferred.make<void>()
    const selected = select()
    const heldRead = Effect.andThen(Deferred.succeed(waiting, undefined),
      Effect.andThen(Deferred.await(release), selected))
    const held = (yield* open(Deps, inspect(heldRead), store())).client().outputs.current
    const pending = yield* Effect.forkChild(held, { startImmediately: true })
    yield* Deferred.await(waiting)
    check("resolve today")
    today = next.host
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

    const fresh = (yield* open(Deps, inspect(select()), store())).client().outputs.current
    check("resolve today")
    const other = change === "different" ? listed("book ← @other.active")
      : change === "local" ? listed() : change === "deny successor" ? denied : mine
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
    // Prove both notebook recorders work, after all inspections.
    for (const [instance, id, book] of [[original, first, "mine"], [next, second, alternative]] as const) {
      const scan = { path: "cart.ts", change: "c1" }
      assert.deepEqual(yield* instance.host.client("c1").operations.review(scan), { ...scan, ids: [7] })
      check(`notebook ${id} ${book}`)
    }
  })).pipe(Effect.timeout("6 seconds"))))
}
