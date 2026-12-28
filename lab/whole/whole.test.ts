import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileJournal } from "@kampus/tea/node"

const source = "theme.txt"
const text = "Check cart.ts"
const a = { id: 7, text }, b = { id: 8, text }, later = { id: 9, text: "Check login.ts" }
const old = { edit: 41 }, current = { edit: 42 }
const all = [a, b, later]
const event = (name: string, data: unknown) => [{ _tag: "event", name, data }]
type Call = [id: string, operation: string, input: unknown, reply: unknown, events: unknown[] | "declined"]

function checkLog(lines: string[], theme: string, plan: Call[]) {
  const rows = lines.map(line => JSON.parse(line).record)
  const birth = rows[0]
  assert.equal(birth._tag, "birth")
  assert.equal(birth.state.cells, null)
  assert.equal(birth.owed.length, 1)
  assert.equal(birth.owed[0].effect._tag, "init")
  const init = birth.owed[0].id
  assert(Number.isSafeInteger(init) && init > 0)
  const messages = rows.filter(r => r._tag === "message")
  assert.equal(messages.length, 2 + 2 * plan.length)
  assert.deepEqual(messages.slice(0, 2).map(m => JSON.parse(m.id)), [["answer", init, "part", 1], ["answer", init, 0]])
  const outcome = theme === "dark" ? { _tag: "success", value: "dark" }
    : { _tag: "failure", value: { _tag: "NoTheme", path: source } }
  assert.deepEqual(messages[0].msg, { _tag: "tool_answer", name: "ReadTheme", input: { path: source }, outcome })
  assert.deepEqual(messages[1].msg, { _tag: "init_ok", cells: { '["theme"]': theme } })
  const applied = rows.filter(r => r._tag === "applied")
  assert.deepEqual(applied.map(r => r.sourceId), messages.map(m => m.id))
  const deliveries = [init]
  for (const [i, [id, operation, input, reply, events]] of plan.entries()) {
    const at = 2 + i * 2
    const call = messages[at], answer = messages[at + 1]
    assert.deepEqual(call.msg, { _tag: "call", id, operation, input })
    const [owed] = applied[at].owed
    assert(Number.isSafeInteger(owed.id) && owed.id > 0)
    deliveries.push(owed.id)
    assert.deepEqual(JSON.parse(answer.id), ["answer", owed.id, 0])
    const { cmd } = answer.msg
    assert.deepEqual(cmd, owed.effect)
    assert.deepEqual([cmd.id, cmd.operation, cmd.input], [id, operation, input])
    if (events === "declined") {
      assert.equal(answer.msg._tag, "step_err")
      assert.deepEqual(answer.msg.error, { _tag: "declined", reply })
    } else {
      assert.equal(answer.msg._tag, "step_ok")
      assert.deepEqual(answer.msg.value.reply, reply)
      assert.deepEqual(answer.msg.value.events, events, `events at ${id}`)
      if (operation === "search") assert.deepEqual(answer.msg.value.writes, {})
    }
  }
  assert.equal(new Set(deliveries).size, deliveries.length)
  assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), deliveries)
  assert.equal(lines.length, 1 + messages.length + applied.length + deliveries.length)
}

for (const selected of ["first", "second"] as const) {
  test(`${selected} duplicate: retry Undo after another Archive, then use the new target`, async t => {
    const dir = mkdtempSync(join(tmpdir(), "whole-notes-"))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const [picked, other] = selected === "first" ? [a, b] : [b, a]
    const active = [other, later]
    const theme = selected === "first" ? "dark" : "light"
    const archive = (key: string, target: typeof old): Call =>
      [key, "archive", { id: picked.id }, target, event("archived", { id: picked.id })]
    const undo = (key: string, target: typeof old): Call =>
      [key, "undoArchive", target, picked, event("restored", picked)]
    const plan: Call[] = [
      ["blank", "save", { text: " " }, { _tag: "InvalidNote" }, "declined"],
      ["007", "save", { text }, a, event("saved", a)], ["7", "save", { text }, b, event("saved", b)],
      ["search", "search", { text: "cart.ts" }, [a, b], []], archive("archive", old),
      ["absent", "archive", { id: picked.id }, { _tag: "NotActive", id: picked.id }, "declined"],
      ["later", "save", { text: later.text }, later, event("saved", later)],
      undo("undo", old), archive("again", current),
    ]
    let prior: string[] = []
    async function run(phase: string) {
      const file = join(dir, "trace")
      writeFileSync(file, "")
      const child = spawnSync(process.execPath, [join(import.meta.dirname, "attempt.ts"), phase, selected], {
        cwd: dir, encoding: "utf8", timeout: 10000,
      })
      assert.ifError(child.error)
      assert.equal(child.status, phase === "stop" ? 17 : 0, `${phase}: ${child.stderr}`)
      const seen = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line))
      assert.deepEqual(seen.shift(), ["start", prior])
      const log = await fileJournal(join(dir, "book"), { fenced: true }).read('["Notes","log"]', 0)
      assert.equal(log._tag, "read")
      const lines = log.entries.map(e => e.record)
      assert.deepEqual(lines.slice(0, prior.length), prior)
      assert.doesNotMatch(lines.join("\n"), /private-marker|ReadDenied/)
      prior = lines
      return seen
    }
    writeFileSync(join(dir, source), theme === "dark" ? theme : "private-marker")
    assert.deepEqual(await run("stop"), [["check", source], ["invoke"], ["reader", source]])
    assert.equal(prior.length, 2)
    unlinkSync(join(dir, source))
    assert.deepEqual(await run("deny"), [["check", source], ["denied", source]])
    assert.equal(prior.length, 3)
    const edits = await run("edit")
    const created = prior.slice(0, 6)
    checkLog(created, theme, [])
    assert.deepEqual(edits, [
      ["check", source], ["invoke"], theme === "dark" ? ["returned", "dark"] : ["failed", true, source],
      ["beforeClient", created], ["open", theme, []], ["blank", "InvalidNote", []],
      ["saved", a, b], ["matches", [a, b], [a, b]], ["archive", { target: old, active: [other] }],
      ["absent", picked.id, [other]], ["later", later, active], ["undo", { restored: picked, active: all }], ["again", { target: current, active }],
    ])
    checkLog(prior, theme, plan)
    const before = prior
    assert.deepEqual(await run("retry"), [
      ["beforeClient", before], ["open", theme, active], ["retry", { restored: picked, active }],
      ["old search", [a, b], active], ["afterRetries", before], ["fresh search", [other], active],
      ["stale", "Unavailable", active], ["current", { restored: picked, active: all }],
    ])
    plan.push(["now", "search", { text: "cart.ts" }, [other], []],
      ["stale", "undoArchive", old, { _tag: "Unavailable" }, "declined"], undo("current", current))
    checkLog(prior, theme, plan)
    const finished = prior
    assert.deepEqual(await run("reopen"), [
      ["beforeClient", finished], ["open", theme, all], ["blank", "InvalidNote", all],
      ["absent", picked.id, all], ["stale again", "Unavailable", all],
    ])
    assert.deepEqual(prior, finished)
  })
}
