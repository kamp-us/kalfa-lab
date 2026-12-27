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

async function boot(phase: string, ticks: number) {
  const journal = fileJournal("book", { fenced: true })
  const reads: number[] = []
  const count = () => reads.splice(0).reduce((total, n) => total + n, 0)
  const store = eventSourcedStore({
    ...journal,
    read: async (...args) => {
      const result = await journal.read(...args)
      assert.equal(result._tag, "read")
      reads.push(result.entries.length)
      return result
    },
  }, {
    key: "history", fenced: true, snapshotEvery: 1,
    state: validator(Model), command: validator(Work), message: validator(Msg),
  })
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
          report.open = count()
          const lookup = Effect.fn(function* (name: string, id: number) {
            const result = yield* answers.kept(id)
            report[name] = [id, result === undefined ? null : result]
          })
          yield* lookup("first", 1)
          if (phase === "second") {
            yield* save(2, "bread")
            report.work = count()
            done(18)
          }
          assert.equal(phase, "finish")
          yield* lookup("second", 2)
          yield* lookup("absent", 3)
          yield* save(1, "replacement")
          yield* lookup("again", 1)
          report.work = count()
          return undefined
        }), { _tag: "repeat" }),
      },
    })
    const live = yield* handle.ready
    if (phase === "start") {
      for (let i = 0; i < ticks; i++) yield* live.dispatch({ _tag: "tick" })
      yield* live.dispatch({ _tag: "begin" })
    }
    yield* live.idle()
    assert.deepEqual(live.getState(), { ticks, answers: 2 })
    if (phase === "reopen") report.open = count()
  })))
  done(0)
}

async function trial(ticks: number) {
  const cwd = mkdtempSync(join(import.meta.dirname, "history-"))
  const runPhase = (phase: string, status = 0) => {
    const child = spawnSync(process.execPath, [import.meta.filename, phase, String(ticks)],
      { cwd, encoding: "utf8", timeout: 15000 })
    assert.ifError(child.error)
    assert.equal(child.status, status, `${phase}: ${child.stderr}`)
    return JSON.parse(readFileSync(join(cwd, phase), "utf8"))
  }
  const inspect = async () => {
    const log = await fileJournal(join(cwd, "book"), { fenced: true }).read('["history","log"]', 0)
    assert.equal(log._tag, "read")
    return log.entries.map(e => e.record)
  }
  const start = runPhase("start", 17)
  const second = runPhase("second", 18)
  const result = runPhase("finish")
  const finished = await inspect()
  const frames = finished.map(line => JSON.parse(line))
  const rows = frames.map(f => f.record)
  assert.equal(finished.length, 2 * ticks + 8)
  assert.equal(rows[0]._tag, "birth")
  assert.equal(rows.at(-1)._tag, "confirmed")
  for (let i = 0; i < ticks + 3; i++) {
    const through = 2 * i + 2
    const message = frames[through - 1]
    const applied = frames[through]
    assert.equal(message.seq, through)
    assert.equal(message.record._tag, "message")
    assert.equal(message.record.msg._tag, i < ticks ? "tick" : i === ticks ? "begin" : "part")
    assert.equal(applied.seq, through + 1)
    assert.equal(applied.record._tag, "applied")
    assert.equal(applied.record.sourceId, message.record.id)
    assert.deepEqual(applied.snapshot, {
      through, state: { ticks: Math.min(ticks, i + 1), answers: Math.max(0, i - ticks) },
    }, `wrong checkpoint for message ${through}`)
  }
  const issued = rows.flatMap(r => r.owed ?? [])
  assert.equal(issued.length, 1)
  assert(Number.isSafeInteger(issued[0].id))
  const delivery = issued[0].id
  const first = [1, part("milk")]
  assert.deepEqual(start, { delivery, saved: [1, "milk"] })
  assert.deepEqual(second, { delivery, first, saved: [2, "bread"], open: second.open, work: 0 })
  assert.deepEqual(result, { delivery, first, second: [2, part("bread")], absent: [3, null],
    saved: [1, "replacement"], again: first, open: result.open, work: 0 })
  assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), [result.delivery])
  assert.deepEqual(rows.filter(r => r.msg?._tag === "part").map(r => [JSON.parse(r.id), r.msg.value]), [
    [["answer", result.delivery, "part", 1], "milk"], [["answer", result.delivery, "part", 2], "bread"],
  ])
  const reopen = runPhase("reopen")
  assert.deepEqual(await inspect(), finished)
  const counts = [second.open, result.open, reopen.open]
  for (const n of counts) assert(Number.isSafeInteger(n) && n > 0)
  console.log(`${ticks} earlier ticks, ${finished.length} log entries: ${counts.join(" / ")} entries on restart, zero during handler checks`)
  return counts
}

const [, , phase, ticks] = process.argv
if (phase) await boot(phase, Number(ticks))
else {
  const short = await trial(0)
  for (const length of [32, 512]) assert.deepEqual(await trial(length), short, "earlier work changed restart reads")
}
