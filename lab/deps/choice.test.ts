import assert from "node:assert/strict"
import test from "node:test"
import { Effect } from "effect"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { memoryJournal } from "@kampus/tea/mem"
import { Brief, Rows } from "../brief/Brief.ts"
import { Deps } from "./Deps.ts"
import { choose, type Choice } from "./choose.ts"

const Book = Program.make("Book", {
  args: {}, operations: {}, events: {}, outputs: { active: Rows, visible: Rows },
})
const store = () => memoryJournal({ fenced: true })
const base: Choice = { role: "book", actor: "mine", output: "active" }
const scenarios = [
  // First vary one thing, then cross names and holders with the alternate output.
  ["unchanged", {}, "A.active", "book ← @mine.active"],
  ["replacement", {}, "B.active", "book ← @mine.active"],
  ["alias", { actor: "desk" }, "A.active", "book ← @desk.active"],
  ["other", { actor: "other" }, "B.active", "book ← @other.active"],
  ["role", { role: "source" }, "A.active", "source ← @mine.active"],
  ["output", { output: "visible" }, "A.visible", "book ← @mine.visible"],
  ["new visible", { output: "visible" }, "B.visible", "book ← @mine.visible"],
  ["other visible", { actor: "other", output: "visible" }, "B.visible", "book ← @other.visible"],
  ["alias visible", { actor: "desk", output: "visible" }, "A.visible", "book ← @desk.visible"],
  ["role visible", { role: "source", output: "visible" }, "A.visible", "source ← @mine.visible"],
  ["role other", { role: "source", actor: "other" }, "B.active", "source ← @other.active"],
  ["role other visible", { role: "source", actor: "other", output: "visible" }, "B.visible", "source ← @other.visible"],
] as const

for (const [name, edit, source, link] of scenarios) for (const reverse of [false, true]) for (const gap of [false, true]) {
  test(`one choice: ${name}, ${gap ? "after a miss" : "direct"}, ${reverse ? "second" : "first"} reviews first`, () =>
    Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const trace: string[] = []
      const check = (...expected: string[]) => assert.deepEqual(trace.splice(0), expected)
      const ids = new Map<string, number>()
      let smallerFirst = false
      const output = (label: string) => Effect.sync(() => {
        trace.push(`read ${label}`)
        const rows = [{ id: ids.get(label) ?? 7, text: "cart.ts" }, { id: 3, text: "also cart.ts" }]
        return smallerFirst ? rows.reverse() : rows
      })
      const start = Effect.fnUntraced(function* (label: string) {
        const setup = Book.implement(() => Effect.succeed({ operations: {}, outputs: {
          active: output(`${label}.active`), visible: output(`${label}.visible`),
        } }))
        return (yield* open(Book, setup, store())).client().outputs
      })
      const a = yield* start("A"), b = yield* start("B")
      const directory = new Map([["mine", a], ["desk", a], ["other", b]])
      const resolve = (actor: string) => { trace.push(`resolve ${actor}`); return directory.get(actor) }
      const unknown = () => {
        assert.equal(choose({ ...base, actor: "missing" }, resolve), undefined)
        check("resolve missing")
      }
      const launch = Effect.fnUntraced(function* (choice: Choice, who: string) {
        const selected = choose(choice, resolve)
        assert(selected)
        const journal = store()
        const brief = yield* open(Brief, selected.brief, journal)
        let allowed = true
        const access = Effect.sync(() => { trace.push(`check ${who}`); return allowed })
        const deps = yield* open(Deps, selected.deps(access), store())
        const answers = new Map<string, unknown>()
        return { brief, journal, answers, current: deps.client().outputs.current,
          permit: (ok: boolean) => { allowed = ok } }
      })
      unknown()
      const draft = { ...base }
      const first = yield* launch(draft, "first")
      check("resolve mine")
      if (gap) {
        directory.delete("mine")
        assert.equal(choose(draft, resolve), undefined)
        check("resolve mine")
      }
      directory.set("mine", name === "replacement" || name === "new visible" ? b : a)
      Object.assign(draft, edit)
      const second = yield* launch(draft, "second")
      check(`resolve ${draft.actor}`)
      unknown()
      // Reuse the caller's object for an unrelated draft after both launches.
      Object.assign(draft, { role: "unused", actor: "missing", output: "visible" })
      const inspect = Effect.fnUntraced(function* (denyFirst = false, denySecond = false) {
        first.permit(!denyFirst)
        second.permit(!denySecond)
        assert.deepEqual(yield* first.current, denyFirst ? { _tag: "denied" }
          : { _tag: "listed", links: ["book ← @mine.active"] })
        check("check first")
        assert.deepEqual(yield* second.current, denySecond ? { _tag: "denied" } : { _tag: "listed", links: [link] })
        check("check second")
      })
      yield* inspect()
      const review = Effect.fnUntraced(function* (job: typeof first, change: string, visit: string | null, expectedIds: number[]) {
        const input = { path: "cart.ts", change }
        const data = { ...input, ids: expectedIds }
        assert.deepEqual(yield* job.brief.client(change).operations.review(input), data)
        check(...(visit === null ? [] : [`read ${visit}`]))
        job.answers.set(change, [{ _tag: "event", name: "reported", data }])
        for (const { journal, answers } of [first, second]) {
          const log = yield* Effect.promise(() => journal.read('["Brief","log"]', 0))
          assert.equal(log._tag, "read")
          const records = log.entries.map(e => JSON.parse(e.record).record)
          const messages = records.filter(r => r._tag === "message")
          assert.deepEqual(records.filter(r => r._tag === "applied").map(r => r.sourceId), messages.map(r => r.id))
          const results = messages.filter(r => r.msg._tag === "step_ok" || r.msg._tag === "step_err")
          assert.deepEqual(results.map(({ msg }) => [msg.cmd.id, msg.value?.events ?? msg.error]), [...answers])
        }
        yield* inspect()
      })
      const jobs = [[first, "A.active"], [second, source]] as const
      const order = reverse ? [...jobs].reverse() : jobs
      for (const [job, visit] of order) yield* review(job, "one", visit, [7, 3])
      ids.set("A.active", 9)
      yield* inspect(true, false)
      yield* inspect(true, true)
      yield* inspect(false, true)
      for (const [job] of order) yield* review(job, "one", null, [7, 3])
      for (const [job, visit] of order) yield* review(job, "two", visit, visit === "A.active" ? [9, 3] : [7, 3])
      smallerFirst = true
      ids.set("B.active", 11)
      ids.set("A.visible", 13)
      ids.set("B.visible", 15)
      const expected = { "A.active": 9, "B.active": 11, "A.visible": 13, "B.visible": 15 }
      for (const [job, visit] of [...order].reverse()) {
        yield* review(job, "three", visit, [3, expected[visit]])
      }
    }))))
}
