import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileJournal } from "@kampus/tea/node"
import { type Call, checkLog, event } from "./journal.ts"

const archive = (id: string, note: number, edit: number): Call =>
  [id, "archive", { id: note }, { edit }, event("archived", { id: note })]
const undo = (id: string, edit: number, note: { id: number, text: string }): Call =>
  [id, "undoArchive", { edit }, note, event("restored", note)]

for (const cut of ["before", "after"]) for (const selected of [7, 8]) {
  test(`Archive ${selected}: lose the reply ${cut} the answer lands`, async t => {
    const dir = mkdtempSync(join(tmpdir(), "lost-archive-"))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const read = (file: string) => readFileSync(join(dir, file), "utf8")
    const first = selected === 7 ? 41 : 42
    const second = first + 1
    function setup(text: string) {
      const a = { id: 7, text }, b = { id: 8, text }
      const plan: Call[] = [
        ["a", "save", { text }, a, event("saved", a)],
        ["b", "save", { text }, b, event("saved", b)],
      ]
      const prior = []
      // Don't let always returning edit 41 pass. Both notebooks have the same collision.
      if (selected === 8) {
        plan.push(archive("prior", 7, 41), undo("prior undo", 41, a))
        prior.push(["handler", 7], ["prior", { target: { edit: 41 }, active: [b] }, { restored: a, active: [a, b] }])
      }
      return { plan, prior, picked: selected === 7 ? a : b, other: selected === 7 ? b : a, all: [a, b] }
    }
    const { plan, prior, picked, other, all } = setup("Check cart.ts")
    const collision = setup("Other notebook")
    const firstCall = archive("007", selected, first)
    async function run(phase: string, prefix: string[]) {
      writeFileSync(join(dir, "trace"), "")
      const child = spawnSync(process.execPath, [join(import.meta.dirname, "lost.ts"), phase, cut, String(selected)], {
        cwd: dir, encoding: "utf8", timeout: 10000,
      })
      assert.ifError(child.error)
      assert.equal(child.status, 0, `${phase}: ${child.stderr}`)
      const seen = read("trace").trim().split("\n").map(line => JSON.parse(line))
      assert.deepEqual(seen.shift(), ["start", prefix])
      const folder = phase === "replacement" ? "other" : "book"
      const log = await fileJournal(join(dir, folder), { fenced: true }).read('["Notes","log"]', 0)
      assert.equal(log._tag, "read")
      const lines = log.entries.map(e => e.record)
      assert.deepEqual(lines.slice(0, prefix.length), prefix)
      return { seen, lines }
    }
    const lost = await run("lose", [])
    const created = lost.lines.slice(0, 6)
    checkLog(created, "dark", [])
    const notebook = JSON.parse(created[0]!).record.state.notebook
    assert.equal(typeof notebook, "string")
    assert(notebook.length > 0)
    const pending = { _tag: "OutcomeUnknown", id: "007", notebook }
    assert.deepEqual(JSON.parse(read("pending")), { note: selected, pending })
    const attempted = lost.seen.find(row => row[0] === "attempted")?.[1]
    assert.equal(attempted?.length, 1)
    assert.deepEqual(lost.seen, [
      ["reader", "theme.txt"], ["ready", created], ["open", []], ...prior, ["handler", selected],
      ["attempted", attempted, cut === "after" ? "appended" : "not written"], ["uncertain", pending],
    ])
    // At the break: one admitted call, optionally one saved answer, never applied yet.
    const prefix = 6 + 5 * plan.length
    checkLog(lost.lines.slice(0, prefix), "dark", plan)
    const tail = lost.lines.slice(prefix).map(line => JSON.parse(line).record)
    assert.deepEqual(tail.map(r => r._tag), cut === "after" ? ["message", "applied", "message"] : ["message", "applied"])
    const answer = JSON.parse(attempted[0]).record
    assert.equal(answer.msg._tag, "step_ok")
    assert.deepEqual(answer.msg.cmd, tail[1].owed[0].effect)
    assert.deepEqual(answer.msg.value.reply, { edit: first })
    assert.deepEqual(answer.msg.value.events, event("archived", { id: selected }))
    if (cut === "after") assert.equal(lost.lines.at(-1), attempted[0])

    const next = await run("second", lost.lines)
    plan.push(firstCall)
    const ready = next.lines.slice(0, prefix + 5)
    checkLog(ready, "dark", plan)
    assert.deepEqual(next.seen, [
      ...(cut === "before" ? [["handler", selected]] : []), ["ready", ready], ["open", [other]],
      ["handler", other.id], ["second", { target: { edit: second }, active: [] }],
    ])
    plan.push(archive("7", other.id, second))
    checkLog(next.lines, "dark", plan)

    const wrong = await run("replacement", [])
    const replacement = JSON.parse(wrong.lines[0]!).record.state.notebook
    assert.equal(typeof replacement, "string")
    assert(replacement.length > 0 && replacement !== notebook)
    const missing = wrong.lines.slice(0, prefix)
    checkLog(missing, "dark", collision.plan)
    checkLog(wrong.lines, "dark", [...collision.plan, firstCall])
    assert.deepEqual(wrong.seen, [
      ["reader", "theme.txt"], ["ready", wrong.lines.slice(0, 6)], ["open", []], ...collision.prior,
      ["beforeMissing", missing], ["missing", { error: pending }, collision.all, missing],
      ["handler", selected], ["collision", { target: { edit: first }, active: [collision.other] }],
      ["beforeCollisionLookup", wrong.lines], ["unresolved", { error: pending }, [collision.other]],
    ])
    const found = await run("recover", next.lines)
    assert.deepEqual(found.seen, [
      ["ready", next.lines], ["open", []], ["wrong input", { _tag: "RequestConflict", id: "007" }],
      ["found", { edit: first }, [], next.lines], ["first undo", { restored: picked, active: [picked] }],
    ])
    plan.push(undo("first undo", first, picked))
    checkLog(found.lines, "dark", plan)
    const repeat = await run("repeat", found.lines)
    assert.deepEqual(repeat.seen, [
      ["ready", found.lines], ["open", [picked]], ["found again", { edit: first }, [picked], found.lines],
      ["stale", "Unavailable", [picked]], ["second undo", { restored: other, active: all }],
    ])
    plan.push(["stale", "undoArchive", { edit: first }, { _tag: "Unavailable" }, "declined"],
      undo("second undo", second, other))
    checkLog(repeat.lines, "dark", plan)
  })
}
