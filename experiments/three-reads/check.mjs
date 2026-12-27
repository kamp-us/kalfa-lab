import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileJournal } from "@kampus/tea/node"

const path = "theme.txt"
const read = ["read", path]
const outcome = theme => theme === "missing"
  ? { _tag: "failure", value: { _tag: "NoTheme", path } }
  : { _tag: "success", value: theme }
const answer = theme => ({ _tag: "tool_answer", name: "ReadTheme", input: { path }, outcome: outcome(theme) })
const lookup = (...values) => [1, 2, 3].map(n => ["lookup", n, values[n - 1] ? answer(values[n - 1]) : null])
const check = n => ["check", n, true]
const staged = (...values) => [
  ...(values.at(-1) === "missing" ? [["missing", true, path]] : []), ["stage", values],
]

async function trial(cut, first, attempted, replacement, third) {
  const dir = `${cut}-${first}`
  mkdirSync(dir)
  const change = theme => writeFileSync(`${dir}/${path}`, `private-marker\n${theme}`)
  const recorded = fileJournal(`${dir}/book`, { fenced: true })
  const second = cut === "before" ? replacement : attempted
  const expected = [first, second, third]
  let prefix = []
  let reads = 0
  let delivery
  const part = n => JSON.stringify(["answer", delivery, "part", n])

  async function run(phase, status, events, saved, applied, ready = false) {
    writeFileSync(`${dir}/trace`, "")
    const child = spawnSync(process.execPath, [resolve("attempt.ts"), phase], {
      cwd: dir, timeout: 10000, encoding: "utf8",
      // PR 27's temporary host uses this switch for a checkpoint on every application.
      env: { ...process.env, CHECKPOINT: "second" },
    })
    assert.ifError(child.error)
    assert.equal(child.status, status, `${dir} ${phase}: ${child.stderr}`)
    const trace = readFileSync(`${dir}/trace`, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line))
    reads += trace.filter(event => event[0] === "read").length
    const log = await recorded.read('["Settings","log"]', 0)
    assert.equal(log._tag, "read")
    const lines = log.entries.map(e => e.record)
    assert.deepEqual(lines.slice(0, prefix.length), prefix)
    if (phase === "reopen") assert.deepEqual(lines, prefix)
    prefix = lines
    assert.doesNotMatch(lines.join("\n"), /private-marker|Denied/)
    const frames = lines.map(line => JSON.parse(line))
    const rows = frames.map(f => f.record)
    const birth = rows[0]
    assert.equal(birth._tag, "birth")
    assert.equal(birth.owed.length, 1)
    assert.equal(birth.owed[0].effect._tag, "init")
    assert.equal(birth.state.cells, null)
    delivery ??= birth.owed[0].id
    assert(Number.isSafeInteger(delivery) && delivery > 0)
    assert.equal(birth.owed[0].id, delivery)
    const ids = [part(1), part(2), part(3), JSON.stringify(["answer", delivery, 0])]
    const cells = { '["themes"]': expected }
    const messages = [...expected.map(answer), { _tag: "init_ok", cells }]
    const tags = ["birth"]
    for (let n = 1; n <= saved; n++) {
      tags.push("message")
      if (n <= applied) tags.push("applied")
    }
    if (ready) {
      // The final confirmation may come on either side of the final application.
      assert.deepEqual(rows.slice(-2).map(r => r._tag).sort(), ["applied", "confirmed"])
      assert.deepEqual(rows.find(r => r._tag === "confirmed").event, { _tag: "effect_confirmed", id: delivery })
      tags.pop()
    }
    assert.deepEqual((ready ? rows.slice(0, -2) : rows).map(r => r._tag), tags)
    const sent = rows.filter(r => r._tag === "message")
    assert.deepEqual(sent.map(r => r.id), ids.slice(0, saved))
    assert.deepEqual(sent.map(r => r.msg), messages.slice(0, saved))
    assert.deepEqual(rows.filter(r => r._tag === "applied").map(r => r.sourceId), ids.slice(0, applied))
    const checkpoints = frames.filter(f => f.snapshot)
    assert.deepEqual(checkpoints.map(f => f.snapshot.through), [2, 4, 6, 8].slice(0, applied))
    for (const { record, snapshot } of checkpoints) {
      assert.equal(record._tag, "applied")
      assert.equal(record.sourceId, rows[snapshot.through - 1].id)
      assert.deepEqual(snapshot.state, { ...birth.state, cells: snapshot.through === 8 ? cells : null })
    }
    if (ready) assert.deepEqual(trace.pop(), ["beforeOutput", lines])
    assert.deepEqual(trace, events, `${dir} ${phase}: wrong work or result`)
    assert.equal(child.stdout, ready ? JSON.stringify(expected) + "\n" : "")
  }

  change(first)
  await run("first", 17, [...lookup(), check(1), read, ["saved", 1, outcome(first)], ...staged(first)], 1, 0)
  const one = [check(1), ...staged(first)]
  const two = [check(2), ...staged(first, second)]
  const landed = cut !== "before"
  change(attempted)
  await run(cut, cut === "lost" ? 0 : 18, [
    ...lookup(first), ...one, check(2), read, ["attempt", part(2), answer(attempted)],
    ...(landed ? [["receipt", "appended"]] : []), ...(cut === "lost" ? [["storage", "save"]] : []),
  ], landed ? 2 : 1, 1)
  change(replacement)
  await run("deny", 0, [
    ...lookup(first, landed ? second : null), ...one, check(2),
    ...(landed ? [] : [read, ["attempt", part(2), answer(second)], ["receipt", "appended"], ["saved", 2, outcome(second)]]),
    ...staged(first, second), ["check", 3, false], ["denied", 3],
  ], 2, 2)
  change(third)
  await run("third", 19, [
    ...lookup(first, second), ...one, ...two, check(3), read, ["saved", 3, outcome(third)], ...staged(...expected),
  ], 3, 2)
  unlinkSync(`${dir}/${path}`)
  await run("finish", 0, [...lookup(...expected), ...one, ...two, check(3), ...staged(...expected)], 4, 4, true)
  await run("reopen", 0, [], 4, 4, true)
  assert.equal(reads, landed ? 3 : 4)
  console.log(`${dir}: ${reads} reads, caller ${JSON.stringify(expected)}`)
}

for (const cut of ["before", "after", "lost"]) {
  await trial(cut, "dark", "missing", "light", "light")
  await trial(cut, "missing", "dark", "light", "dark")
}
