import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileJournal } from "@kampus/tea/node"
import { type Call, checkLog, event } from "./journal.ts"

const source = "theme.txt"
const text = "Check cart.ts"
const a = { id: 7, text }, b = { id: 8, text }, later = { id: 9, text: "Check login.ts" }
const old = { edit: 41 }, current = { edit: 42 }
const all = [a, b, later]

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
