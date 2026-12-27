import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { fileJournal } from "@kampus/tea/node"

const path = "theme.txt"
const allow = ["check", path, true]
const deny = ["check", path, false]
const read = [allow, ["read", path]]
const dark = ["staged", "dark"]
const fallback = [["NoTheme", path], ["staged", "light"]]
const record = (row: string) => JSON.parse(row).record

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "theme-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const trace = join(dir, "trace")
  const source = join(dir, path)
  const write = (theme: string) => writeFileSync(source, `private-marker\n${theme}`)
  const run = (phase: string, expected: unknown[], status = 0, output = "") => {
    writeFileSync(trace, "")
    const child = spawnSync(process.execPath, ["theme-child.ts", dir, phase], { encoding: "utf8", timeout: 10000 })
    assert.ifError(child.error)
    assert.equal(child.status, status, `${phase}: ${child.stderr}`)
    const events = readFileSync(trace, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line))
    assert.deepEqual(events, expected, phase)
    assert.equal(child.stdout.trim(), output, phase)
  }
  const inspect = async () => {
    const log = await fileJournal(join(dir, "book"), { fenced: true }).read('["Settings","log"]', 0)
    assert.equal(log._tag, "read")
    const rows = log.entries.map(e => e.record)
    assert.doesNotMatch(JSON.stringify(rows), /private-marker|other\.txt|ReadDenied/)
    return rows
  }
  const saved = async (outcome: unknown) => {
    const rows = await inspect()
    assert.equal(rows.length, 2)
    const [birth, part] = rows.map(record)
    assert.equal(birth._tag, "birth")
    assert.equal(birth.state.cells, null)
    const init = birth.owed[0].id
    assert(Number.isSafeInteger(init))
    assert.equal(part._tag, "message")
    assert.deepEqual(JSON.parse(part.id), ["answer", init, "part", 1])
    assert.deepEqual(part.msg, { _tag: "tool_answer", name: "ReadTheme", input: { path }, outcome })
    return rows
  }
  const recover = async (pending: string[], expected: unknown[], theme: string) => {
    run("open", [allow, ...expected], 0, theme)
    const complete = await inspect()
    assert.deepEqual(complete.slice(0, pending.length), pending)
    assert.equal(complete.length, 6)
    const init = complete.map(record).find(row => row.msg?._tag === "init_ok")
    assert.deepEqual(init.msg, { _tag: "init_ok", cells: { '["theme"]': theme } })
    run("open", [], 0, theme)
    assert.deepEqual(await inspect(), complete)
  }
  return { source, write, run, inspect, saved, recover }
}

test("a fresh creation reads once and the next open needs no file", async t => {
  const { write, recover } = fixture(t)
  write("dark")
  await recover([], [read[1], dark], "dark")
})

for (const cut of ["reject", "lost"]) {
  test(`Tool append: ${cut}`, async t => {
    const { write, run, inspect, saved, recover } = fixture(t)
    write("light")
    run(cut, [...read, ["append", cut]])
    write("dark")
    if (cut === "lost") {
      const pending = await saved({ _tag: "success", value: "light" })
      await recover(pending, [["staged", "light"]], "light")
    } else {
      const pending = await inspect()
      assert.deepEqual(pending.map(record).map(row => row._tag), ["birth"])
      await recover(pending, [read[1], dark], "dark")
    }
  })
}

test("only a saved Tool answer survives; permission and input still matter", async t => {
  const { source, write, run, inspect, saved, recover } = fixture(t)
  run("deny", [deny])
  const birth = await inspect()
  assert.equal(birth.length, 1)
  write("light")
  run("before", read, 17)
  assert.deepEqual(await inspect(), birth)
  write("dark")
  run("after", read, 18)
  const answer = await saved({ _tag: "success", value: "dark" })
  assert.equal(answer[0], birth[0])

  write("light")
  run("deny", [deny])
  const pending = await inspect()
  assert.deepEqual(pending.slice(0, 2), answer)
  assert.deepEqual(pending.map(record).map(row => row._tag), ["birth", "message", "applied"])
  run("changed", [["check", "other.txt", true]])
  assert.deepEqual(await inspect(), pending)
  run("twice", [allow, dark])
  assert.deepEqual(await inspect(), pending)
  rmSync(source)
  await recover(pending, [dark], "dark")
})

test("running the same Effect twice on a fresh journal reads only once", async t => {
  const { write, run, saved, recover } = fixture(t)
  write("light")
  run("twice", [...read, ["staged", "light"]])
  const answer = await saved({ _tag: "success", value: "light" })
  await recover(answer, [["staged", "light"]], "light")
})

test("NoTheme is a real error both before the staged fallback is lost and on replay", async t => {
  const { write, run, saved, recover } = fixture(t)
  write("")
  run("stage", [...read, ...fallback], 19)
  const answer = await saved({ _tag: "failure", value: { _tag: "NoTheme", path } })
  write("dark")
  await recover(answer, fallback, "light")
})
