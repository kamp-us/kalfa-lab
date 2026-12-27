import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileJournal } from "@kampus/tea/node"

const path = "notes.md"
const no = ["check", path, false]
const read = (lines: string[]) => [["check", path, true], ["attempt", path], ["read", path, lines]]

test("check both callers on every unfinished attempt; replay only the complete answer", async t => {
  const dir = mkdtempSync(join(tmpdir(), "reader-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const trace = join(dir, "trace")
  const source = join(dir, path)
  const write = (lines: string[], file = source) => writeFileSync(file, lines.join("\n"))
  const inspect = async () => {
    const log = await fileJournal(join(dir, "book"), { fenced: true }).read('["Notes","log"]', 0)
    assert.equal(log._tag, "read")
    return log.entries.map(e => e.record)
  }
  const run = (phase: string, expected: unknown[], status = 0) => {
    writeFileSync(trace, "") // The separate journal survives. The observer starts fresh.
    const child = spawnSync(process.execPath, ["reader-child.ts", dir, phase], { encoding: "utf8", timeout: 10000 })
    assert.ifError(child.error)
    assert.equal(child.status, status, `${phase}: ${child.stderr}`)
    const events = readFileSync(trace, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line))
    assert.deepEqual(events, expected, phase)
    if (phase === "open") return JSON.parse(child.stdout)
    assert.equal(child.stdout, "")
  }

  run("deny", [no]) // The file doesn't exist yet.
  const pending = await inspect()
  assert.equal(pending.length, 1)
  const birth = JSON.parse(pending[0]!).record
  assert.equal(birth._tag, "birth")
  assert(typeof birth.state.notebook === "string" && birth.state.notebook.length > 0)
  assert.equal(birth.state.cells, null)
  assert.equal(birth.owed.length, 1)
  assert.equal(birth.owed[0].effect._tag, "init")
  const init = birth.owed[0].id
  assert(Number.isSafeInteger(init))

  const rejected = ["Weekend", "cart"]
  write(rejected)
  run("withdraw", [...read(rejected), ["staged", "Weekend"], no])
  assert.deepEqual(await inspect(), pending)

  const abandoned = ["Monday", "login"]
  write(abandoned)
  run("stage", [...read(abandoned), ["staged", "Monday"]], 17)
  assert.deepEqual(await inspect(), pending)
  rmSync(source)
  run("deny", [no])
  assert.deepEqual(await inspect(), pending)

  // Different markers show which of the two calls supplied each field.
  const first = ["Tuesday", "discard"]
  const second = ["Wednesday", "rice", "milk"]
  write(first)
  write(second, join(dir, "next.md"))
  run("answer", [...read(first), ["staged", "Tuesday"], ...read(second)], 18)
  const saved = await inspect()
  assert.equal(saved.length, 2)
  assert.equal(saved[0], pending[0])
  const answer = JSON.parse(saved[1]!).record
  assert.equal(answer._tag, "message")
  assert.deepEqual(JSON.parse(answer.id), ["answer", init, 0])
  assert.deepEqual(answer.msg, { _tag: "init_ok", cells: { '["title"]': "Tuesday", '["lines"]': ["rice", "milk"] } })
  const excluded = /Weekend|cart|Monday|login|discard|Wednesday/
  assert.doesNotMatch(JSON.stringify(saved), excluded)

  rmSync(source)
  const want = { title: "Tuesday", lines: ["rice", "milk"] }
  assert.deepEqual(run("open", []), want)
  const completed = await inspect()
  assert.deepEqual(completed.slice(0, 2), saved)
  assert.equal(completed.length, 4)
  assert.doesNotMatch(JSON.stringify(completed), excluded)
  assert.deepEqual(run("open", []), want)
  assert.deepEqual(await inspect(), completed)
})
