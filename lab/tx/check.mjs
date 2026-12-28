import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync } from "node:fs"

const build = process.argv[2]
assert(["current", "workspace"].includes(build))
const text = "check cart.ts"
const first = { id: 7, text }
const save = note => ({ _tag: "event", name: "saved", data: note })
const tried = n => ({ _tag: "event", name: "tried", data: n })
const refusal = { _tag: "CannotClear" }

// Expectations come from the caller's scenario, not from what the handler wrote.
//                       declined   keep note on current   keep note on workspace
const cases = [
  ["nested",             true,      false,                 false],
  ["flat",               true,      false,                 false],
  ["bare",               true,      false,                 true],
  ["late",               true,      false,                 true],
  ["caught",             false,     true,                  true],
  ["ok",                 false,     true,                  true],
]

function observe(records) {
  const messages = records.filter(r => r._tag === "message").map(r => r.msg)
  const answers = records.filter(r => ["step_err", "step_ok"].includes(r.msg?._tag))
  const calls = messages.filter(m => m._tag === "call").map(m => m.id)
  assert.deepEqual(calls, answers.map(a => a.msg.cmd.id))
  return answers.map(({ id, msg }) => {
    assert.equal(records.filter(r => r._tag === "applied" && r.sourceId === id).length, 1)
    const { reply, events = [], writes = {} } = msg._tag === "step_err" ? msg.error : msg.value
    return { id: msg.cmd.id, kind: msg._tag, reply, writes, events }
  })
}

function check([name, declined, old, proposed], cut, notice) {
  const dir = `${name}-${cut}-${notice}`
  mkdirSync(dir)
  function run(phase) {
    const args = ["attempt.ts", dir, name, cut, notice, phase]
    const r = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 15000 })
    assert.equal(r.status, phase === "stop" ? 17 : 0, `${dir} ${phase}: ${r.error ?? r.stderr}`)
    if (phase !== "stop") return JSON.parse(r.stdout)
  }
  const saved = build === "current" ? old : proposed
  const count = build === "current" && declined ? 0 : 1
  const notes = saved ? [first] : []
  const next = { id: saved ? 8 : 7, text: saved ? "" : text }
  const noteWrites = (note, all) => ({ '["ids"]': note.id + 1, '["draft"]': "", '["notes"]': all })
  const attempts = n => n ? { '["attempts"]': n } : {}
  const outside = n => notice === "notice" && n ? [tried(n)] : []
  const held = {
    id: "held", kind: declined ? "step_err" : "step_ok", reply: declined ? refusal : first,
    writes: { ...attempts(count), ...(saved ? noteWrites(first, notes) : {}) },
    events: [...outside(count), ...(saved ? [save(first)] : [])],
  }
  run("stop")
  const a = run("recover")
  assert.deepEqual(a.seen, { attempts: count, draft: saved ? "" : text, notes })
  assert.deepEqual(a.reply, declined ? "CannotClear" : first)
  assert.deepEqual(observe(a.records), [held])
  assert.deepEqual(a.fresh, next)
  if (cut === "after" && notice === "quiet") {
    console.log(build, name, { reply: a.reply, ...a.seen, nextId: a.fresh.id })
  }

  const b = run("repeat")
  const all = [...notes, next]
  assert.deepEqual(b.seen, { attempts: count + 1, draft: "", notes: all })
  assert.deepEqual(b.reply, a.reply)
  assert.deepEqual(b.fresh, next)
  assert.deepEqual(observe(b.records), [held, {
    id: "fresh", kind: "step_ok", reply: next,
    writes: { ...attempts(count + 1), ...noteWrites(next, all) }, events: [...outside(count + 1), save(next)],
  }])
  const fail = name !== "ok"
  const expected = [`stop:${fail}`]
  if (cut === "before") expected.push(`recover:${fail}`)
  expected.push("recover:false")
  assert.deepEqual(readFileSync(`${dir}/runs`, "utf8").trim().split("\n"), expected)
}

let failed = 0
for (const row of cases) for (const cut of ["before", "after"]) for (const notice of ["quiet", "notice"]) {
  try { check(row, cut, notice) } catch (error) {
    console.error(build, row[0], cut, notice, error)
    failed++
  }
}
console.log(`${build}: ${cases.length * 4} restart cases, ${failed} mismatches against that build's predictions`)
if (failed) process.exitCode = 1
