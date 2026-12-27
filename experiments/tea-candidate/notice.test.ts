import assert from "node:assert/strict"
import test from "node:test"
import { Cause, Effect, Exit, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import type { FencedJournal } from "@kampus/tea/persistence"
import { StoreFailed } from "@kampus/tea/effect"
import { Program, State } from "@kalfa/program"
import { open } from "@kalfa/program/lab"

const Page = Program.make("Page", { args: {}, operations: {}, events: {}, outputs: { title: Schema.String } })
class Denied extends Schema.TaggedError<Denied>()("Denied", { path: Schema.String }) {}

function fixture() {
  const journal = memoryJournal({ fenced: true })
  const calls: string[] = []
  const inspect = async () => {
    const log = await journal.read('["Page","log"]', 0)
    assert.equal(log._tag, "read")
    return log.entries.map(e => JSON.parse(e.record).record)
  }
  const start = (name: string, job: Effect.Effect<void, Denied>, target: FencedJournal = journal) => {
    const setup = Page.implement(Effect.fn(function* () {
      const { title } = yield* State.Struct({ title: State.make(Schema.String, "") })
      yield* Program.addInitializer(Effect.gen(function* () {
        calls.push(name)
        yield* title.set(name)
        yield* job
      }))
      return { operations: {}, outputs: { title: title.get } }
    }))
    return Effect.runPromiseExit(open(Page, setup, target).pipe(
      Effect.flatMap(host => host.client().outputs.title), Effect.scoped, Effect.timeout("5 seconds"),
    ))
  }
  return { journal, inspect, start, calls }
}

test("one refusal object can arrive as a typed failure or a defect on separate retries", async () => {
  const { inspect, start, calls } = fixture()
  const denied = new Denied({ path: "cover.txt" })
  for (const phase of ["first", "typed", "defect", "again"]) {
    const defect = phase === "defect"
    const exit = await start(phase, defect ? Effect.die(denied) : Effect.fail(denied))
    assert(Exit.isFailure(exit))
    assert.equal(Cause.squash(exit.cause), denied)
    assert.equal(Cause.hasFails(exit.cause), !defect)
    assert.equal(Cause.hasDies(exit.cause), defect)
    const rows = await inspect()
    assert.deepEqual(rows.map(r => r._tag), ["birth"])
    assert.equal(rows[0].state.cells, null)
    assert.doesNotMatch(JSON.stringify(rows), /cover\.txt|Denied/)
  }
  for (const phase of ["accepted", "reopen"]) {
    const exit = await start(phase, Effect.void)
    assert(Exit.isSuccess(exit))
    assert.equal(exit.value, "accepted")
  }
  assert.deepEqual(calls, ["first", "typed", "defect", "again", "accepted"])
})

for (const lost of [false, true]) {
  test(`second confirmation attempt ${lost ? "lost its acknowledgement" : "never landed"}`, async () => {
    const { journal, start, inspect, calls } = fixture()
    const confirmations: number[] = []
    const cut: FencedJournal = {
      ...journal,
      async appendFenced(key, lines, expected) {
        const rows = lines.map(line => JSON.parse(line).record)
        const confirm = rows.find(r => r._tag === "confirmed")
        if (!confirm) return journal.appendFenced(key, lines, expected)
        confirmations.push(confirm.event.id)
        const before = await inspect()
        if (confirmations.length === 2) {
          const answer = before.find(r => r.msg?._tag === "init_ok")
          assert(answer)
          assert.deepEqual(answer.msg.cells, { '["title"]': "original" })
          assert.deepEqual(before.filter(r => r._tag === "applied").map(r => r.sourceId), [answer.id])
          if (lost) assert.equal((await journal.appendFenced(key, lines, expected))._tag, "appended")
        }
        return { _tag: "journal_io", operation: "append", uncertain: lost && confirmations.length === 2, message: "cut" }
      },
    }
    for (const phase of ["original", "retry"]) {
      const exit = await start(phase, Effect.void, cut)
      assert(Exit.isFailure(exit))
      assert(Cause.hasFails(exit.cause))
      const failure = Cause.squash(exit.cause)
      assert(failure instanceof StoreFailed)
      assert.equal(failure.operation, "save")
      const rows = await inspect()
      const id = rows[0].owed[0].id
      assert(Number.isSafeInteger(id) && id > 0)
      assert.deepEqual(confirmations, phase === "original" ? [id] : [id, id])
      assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), lost && phase === "retry" ? [id] : [])
    }
    for (const phase of ["finish", "reopen"]) {
      const exit = await start(phase, Effect.void)
      assert(Exit.isSuccess(exit))
      assert.equal(exit.value, "original")
      const rows = await inspect()
      assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), [confirmations[0]])
      assert.deepEqual(calls, ["original"])
    }
  })
}
