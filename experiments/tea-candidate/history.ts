import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { defineMachine, deliveryIdOf } from "@kampus/tea"
import { Cmd, recover, run } from "@kampus/tea/effect"
import { fileJournal } from "@kampus/tea/node"
import { eventSourcedStore } from "@kampus/tea/persistence"
import { Effect, Schema } from "effect"

const Model = Schema.Struct({ ticks: Schema.Int, answers: Schema.Int })
const Work = Schema.TaggedStruct("work", {})
const Part = Schema.TaggedStruct("part", { value: Schema.String })
const Msg = Schema.Union([Schema.TaggedStruct("tick", {}), Schema.TaggedStruct("begin", {}), Part])
const machine = defineMachine({
  types: { model: {} as typeof Model.Type, cmd: {} as typeof Work.Type, msg: {} as typeof Msg.Type },
  init: loaded => [loaded ?? { ticks: 0, answers: 0 }, []],
  update: {
    tick: s => [{ ...s, ticks: s.ticks + 1 }, []],
    begin: s => [s, [Work.make({})]],
    part: s => [{ ...s, answers: s.answers + 1 }, []],
  },
})
const part = (value: string) => Part.make({ value })
function validator<S extends Schema.Top>(schema: S) {
  const valid = Schema.is(schema)
  return { safeParse: (data: unknown) => valid(data) ? { success: true, data } as const : { success: false } as const }
}

type Timing = "before" | "pending" | "applied"
type Phase = "start" | "apply" | "queue" | "second" | "finish" | "reopen"
async function boot(phase: string, ticks: number, timing: Timing) {
  const journal = fileJournal("book", { fenced: true })
  const reads: number[] = []
  const takeReads = () => reads.splice(0)
  const store = eventSourcedStore({
    ...journal,
    read: async (...args) => {
      const result = await journal.read(...args)
      assert.equal(result._tag, "read")
      for (const entry of result.entries) reads.push(entry.seq)
      return result
    },
  }, {
    key: "history", fenced: true, snapshotEvery: 1,
    state: validator(Model), command: validator(Work), message: validator(Msg),
  })
  if (phase === "queue") {
    for (let i = 0; i < ticks; i++) {
      const { appended } = await store.appendMessage({
        _tag: "message", id: JSON.stringify(["caller", `tick-${i}`]), at: Date.now(), msg: { _tag: "tick" },
      })
      assert.equal(appended, true)
    }
    return
  }
  const report: Record<string, unknown> = {}
  const done = (status: number) => {
    writeFileSync(phase, JSON.stringify(report))
    process.exit(status)
  }
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const handle = yield* run(machine, {
      store, onError: error => { throw error },
      interpret: {
        work: recover((_: typeof Work.Type, ctx?: unknown) => Effect.gen(function* () {
          const answers = Cmd.answers<typeof Part.Type>(ctx)
          assert(answers)
          assert.notEqual(phase, "reopen", "confirmed work ran again")
          report.delivery = deliveryIdOf(ctx)
          const save = Effect.fn(function* (id: number, value: string) {
            yield* answers.save(part(value), id)
            report.saved = [id, value]
          })
          if (phase === "start") {
            yield* save(1, "milk")
            done(17)
          }
          report.open = takeReads()
          const lookup = Effect.fn(function* (name: string, id: number) {
            const result = yield* answers.kept(id)
            report[name] = [id, result === undefined ? null : result]
          })
          yield* lookup("first", 1)
          if (phase === "apply") {
            report.work = takeReads()
            done(19)
          }
          if (phase === "second") {
            yield* save(2, "bread")
            report.work = takeReads()
            done(18)
          }
          assert.equal(phase, "finish")
          yield* lookup("second", 2)
          yield* lookup("absent", 3)
          yield* save(1, "replacement")
          yield* lookup("again", 1)
          report.work = takeReads()
          return undefined
        }), { _tag: "repeat" }),
      },
    })
    const live = yield* handle.ready
    if (phase === "start") {
      if (timing === "before") {
        for (let i = 0; i < ticks; i++) yield* live.dispatch({ _tag: "tick" })
      }
      yield* live.dispatch({ _tag: "begin" })
    }
    yield* live.idle()
    assert.deepEqual(live.getState(), { ticks, answers: 2 })
    if (phase === "reopen") report.open = takeReads()
  })))
  done(0)
}

async function trial(ticks: number, timing: Timing) {
  const cwd = mkdtempSync(join(import.meta.dirname, "history-"))
  const runPhase = (phase: Phase, status = 0) => {
    const child = spawnSync(process.execPath, [import.meta.filename, phase, String(ticks), timing],
      { cwd, encoding: "utf8", timeout: 45000 })
    assert.ifError(child.error)
    assert.equal(child.status, status, `${phase}: ${child.stderr}`)
    if (phase !== "queue") return JSON.parse(readFileSync(join(cwd, phase), "utf8"))
  }
  const inspect = async () => {
    const log = await fileJournal(join(cwd, "book"), { fenced: true }).read('["history","log"]', 0)
    assert.equal(log._tag, "read")
    return log.entries.map(e => e.record)
  }
  const start = runPhase("start", 17)
  if (timing !== "before") {
    const saved = await inspect()
    assert.equal(saved.length, 4)
    const milk = JSON.parse(saved[3]!).record
    assert.deepEqual(milk.msg, part("milk"))
    if (timing === "applied") {
      const resumed = runPhase("apply", 19)
      assert.deepEqual(resumed, { delivery: start.delivery, first: [1, part("milk")], open: [4, 3, 4], work: [] })
    }
    // Check the boundary even with an empty queue. The final log alone cannot
    // distinguish applying milk now from applying it on the next restart.
    const prefix = await inspect()
    assert.deepEqual(prefix.slice(0, 4), saved)
    assert.equal(prefix.length, timing === "applied" ? 5 : 4, "wrong state before queue")
    if (timing === "applied") {
      const frame = JSON.parse(prefix[4]!)
      assert.equal(frame.record._tag, "applied")
      assert.equal(frame.record.sourceId, milk.id)
      assert.deepEqual(frame.snapshot, { through: 4, state: { ticks: 0, answers: 1 } })
    }
    runPhase("queue")
    const queued = await inspect()
    assert.deepEqual(queued.slice(0, prefix.length), prefix)
    assert.deepEqual(queued.slice(prefix.length).map(line => JSON.parse(line).record.id),
      Array.from({ length: ticks }, (_, i) => JSON.stringify(["caller", `tick-${i}`])))
  }
  const second = runPhase("second", 18)
  const waiting = await inspect()
  // No queued updates remain. Only the second answer still needs applying.
  assert.deepEqual(JSON.parse(waiting.at(-2)!).snapshot.state, { ticks, answers: 1 })
  assert.deepEqual(JSON.parse(waiting.at(-1)!).record.msg, part("bread"))
  const result = runPhase("finish")
  const finished = await inspect()
  assert.deepEqual(finished.slice(0, -2), waiting)
  const frames = finished.map(line => JSON.parse(line))
  const rows = frames.map(f => f.record)
  assert.equal(finished.length, 2 * ticks + 8)
  for (const [i, frame] of frames.entries()) assert.equal(frame.seq, i + 1, "wrong journal position")
  assert.equal(rows[0]._tag, "birth")
  assert.equal(rows.at(-1)._tag, "confirmed")
  const messages = frames.filter(f => f.record._tag === "message")
  const steps = frames.filter(f => f.record._tag === "applied")
  const updates = Array(ticks).fill("tick")
  const order = timing === "before" ? [...updates, "begin", "part", "part"] : ["begin", "part", ...updates, "part"]
  assert.deepEqual(messages.map(f => f.record.msg._tag), order)
  assert.equal(steps.length, order.length)
  assert.equal(new Set(messages.map(f => f.record.id)).size, messages.length)
  const state = { ticks: 0, answers: 0 }
  for (const [i, message] of messages.entries()) {
    const step = steps[i]
    assert(message.seq < step.seq)
    assert.equal(step.record.sourceId, message.record.id)
    if (order[i] === "tick") state.ticks++
    if (order[i] === "part") state.answers++
    assert.deepEqual(step.snapshot, { through: message.seq, state }, `wrong checkpoint for message ${message.seq}`)
  }
  const issued = rows.flatMap(r => r.owed ?? [])
  assert.equal(issued.length, 1)
  assert(Number.isSafeInteger(issued[0].id))
  const delivery = issued[0].id
  const first = [1, part("milk")]
  assert.deepEqual(start, { delivery, saved: [1, "milk"] })
  assert.deepEqual(second, { delivery, first, saved: [2, "bread"], open: second.open, work: [] })
  assert.deepEqual(result, { delivery, first, second: [2, part("bread")], absent: [3, null],
    saved: [1, "replacement"], again: first, open: result.open, work: [] })
  assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), [result.delivery])
  assert.deepEqual(rows.filter(r => r.msg?._tag === "part").map(r => [JSON.parse(r.id), r.msg.value]), [
    [["answer", result.delivery, "part", 1], "milk"], [["answer", result.delivery, "part", 2], "bread"],
  ])
  const reopen = runPhase("reopen")
  assert.deepEqual(await inspect(), finished)
  const counts = [second.open, result.open, reopen.open].map((entries: number[]) => {
    assert(Array.isArray(entries))
    for (const n of entries) assert(Number.isSafeInteger(n) && n > 0 && n <= frames.length)
    return entries.length
  })
  // Always compare the restart after bread, not the second process restart.
  const positions = new Set<number>(result.open)
  const expected = frames.slice(0, -1).filter(frame => {
    switch (timing) {
      case "before": return frame.seq > 2 * ticks
      case "pending": return true
      // The walk skips the queued messages except the one just before the
      // first update checkpoint. It still visits all their applications.
      case "applied": return frame.seq <= 5 || frame.seq >= 5 + ticks
    }
  })
  assert.deepEqual(positions, new Set(expected.map(frame => frame.seq)), "different journal positions after bread")
  const afterBread = { entries: result.open.length, distinct: positions.size }
  console.log(`${timing}: ${ticks} ticks, ${counts[0]} before saving bread, ${afterBread.entries} after bread (${positions.size} distinct), ${counts[2]} after confirmation`)
  return { beforeBread: counts[0], afterBread, reopen: counts[2] }
}

const [, , phase, ticks, timing] = process.argv
if (phase) {
  assert(timing === "before" || timing === "pending" || timing === "applied")
  await boot(phase, Number(ticks), timing)
} else {
  // These numbers identify the pinned build's measurements, not a public cost guarantee.
  const short = await trial(0, "before")
  assert.deepEqual(short, { beforeBread: 3, afterBread: { entries: 13, distinct: 7 }, reopen: 3 })
  assert.deepEqual(await trial(0, "pending"), short)
  assert.deepEqual(await trial(0, "applied"), { ...short, beforeBread: 5 })
  for (const [length, applied, pending] of [
    [32, [106, 77, 40], [35, 109, 71]],
    [512, [1546, 1037, 520], [515, 1549, 1031]],
  ] as const) {
    assert.deepEqual(await trial(length, "before"), short, "earlier work changed restart reads")
    for (const [schedule, [beforeBread, entries, distinct]] of [["applied", applied], ["pending", pending]] as const) {
      assert.deepEqual(await trial(length, schedule), { beforeBread, afterBread: { entries, distinct }, reopen: 3 },
        "journal read measurements changed; recheck the pinned comparison")
    }
  }
}
