import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileJournal } from "@kampus/tea/node"

const path = "theme.txt"
const check = n => ["check", n, true]
const read = ["read", path]
const stage = (...values) => ["staged", values]
const failure = theme => theme === "missing" ? [["NoTheme", path]] : []
const outcome = theme => theme === "missing"
  ? { _tag: "failure", value: { _tag: "NoTheme", path } }
  : { _tag: "success", value: theme }
const answer = theme => ({ _tag: "tool_answer", name: "ReadTheme", input: { path }, outcome: outcome(theme) })

async function trial(first, second, schedule) {
  const checkpoint = schedule === "checkpoint"
  const dir = `${first}-${second}-${schedule}`
  mkdirSync(dir)
  const change = theme => writeFileSync(`${dir}/${path}`, `private-marker\n${theme}`)
  const trace = `${dir}/trace`
  const run = (phase, status = 0) => {
    writeFileSync(trace, "")
    const child = spawnSync(process.execPath, [resolve("attempt.ts"), phase], {
      cwd: dir, timeout: 10000, encoding: "utf8",
      env: { ...process.env, CHECKPOINT: checkpoint && phase === "finish" ? "second" : "default" },
    })
    assert.ifError(child.error)
    assert.equal(child.status, status, `${dir} ${phase}: ${child.stderr}`)
    const events = readFileSync(trace, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line))
    if (phase !== "finish" && phase !== "reopen") assert.equal(child.stdout, "")
    return { events, stdout: child.stdout }
  }
  let prefix = []
  const inspect = async tags => {
    const log = await fileJournal(`${dir}/book`, { fenced: true }).read('["Settings","log"]', 0)
    assert.equal(log._tag, "read")
    const lines = log.entries.map(e => e.record)
    assert.deepEqual(lines.slice(0, prefix.length), prefix)
    assert.doesNotMatch(JSON.stringify(lines), /private-marker|other\.txt|Denied/)
    prefix = lines
    const frames = lines.map(line => JSON.parse(line))
    const rows = frames.map(f => f.record)
    const completed = tags.endsWith(" done")
    const expected = tags.split(" ")
    if (completed) {
      expected.pop()
      // Both must exist by first use. Neither order between them is required.
      assert.deepEqual(rows.slice(-2).map(r => r._tag).sort(), ["applied", "confirmed"])
    }
    assert.deepEqual((completed ? rows.slice(0, -2) : rows).map(r => r._tag), expected)
    const birth = rows[0]
    assert.equal(birth.state.cells, null)
    assert.equal(birth.owed.length, 1)
    assert.equal(birth.owed[0].effect._tag, "init")
    const id = birth.owed[0].id
    assert(Number.isSafeInteger(id) && id > 0)
    const ids = [["answer", id, "part", 1], ["answer", id, "part", 2], ["answer", id, 0]].map(x => JSON.stringify(x))
    const messages = rows.filter(r => r._tag === "message")
    assert.deepEqual(messages.map(m => m.id), ids.slice(0, messages.length))
    assert.deepEqual(messages.slice(0, 2).map(m => m.msg), [answer(first), answer(second)].slice(0, messages.length))
    const applied = rows.filter(r => r._tag === "applied")
    assert.deepEqual(applied.map(a => a.sourceId), ids.slice(0, applied.length))
    const snapshots = frames.filter(f => f.snapshot)
    assert.deepEqual(snapshots.map(f => f.snapshot.through), checkpoint && completed ? [4, 6] : [])
    for (const { record, snapshot } of snapshots) {
      assert.equal(record._tag, "applied")
      assert.equal(record.sourceId, rows[snapshot.through - 1].id)
      const cells = snapshot.through === 4 ? null : messages[2].msg.cells
      assert.deepEqual(snapshot.state, { ...birth.state, cells })
    }
    if (completed) {
      assert.deepEqual(rows.find(r => r._tag === "confirmed").event, { _tag: "effect_confirmed", id })
      return messages[2].msg
    }
  }

  const lookups = (one, two) => [["lookup", 1, one ? answer(one) : null], ["lookup", 2, two ? answer(two) : null]]
  const start = [...lookups(), check(1), read, ["saved", 1, outcome(first)], ...failure(first), stage(first)]
  const replay = [check(1), ...failure(first), stage(first)]
  change(first)
  assert.deepEqual(run("first", 17).events, start)
  await inspect("birth message")
  change(second)
  assert.deepEqual(run("deny").events, [...lookups(first), ...replay, ["check", 2, false]])
  await inspect("birth message applied")
  assert.deepEqual(run("second", 18).events, [...lookups(first), ...replay, check(2), read,
    ["saved", 2, outcome(second)], ...failure(second), stage(first, second)])
  await inspect("birth message applied message")
  change("light")
  if (schedule === "mismatch") {
    assert.deepEqual(run("catch").events, [...lookups(first, second), ...replay, check(2), ["caught"]])
    await inspect("birth message applied message applied")
    assert.deepEqual(run("omit").events, [...lookups(first, second), ...replay])
    await inspect("birth message applied message applied")
  }
  const { events, stdout } = run("finish")
  const completed = "birth message applied message applied message done"
  const init = await inspect(completed)
  assert.deepEqual(events.pop(), ["beforeOutput", prefix])
  const reread = events.some(e => e[0] === "read")
  const actualFirst = reread ? "light" : first
  const pair = [actualFirst, second]
  assert.deepEqual(events, [
    ...(checkpoint ? [["checkpoint", 4]] : []), ...lookups(reread ? null : first, second),
    check(1), ...(reread ? [read, ["saved", 1, outcome("light")]] : []), ...failure(actualFirst), stage(actualFirst),
    check(2), ...failure(second), stage(...pair), ...(checkpoint ? [["checkpoint", 6]] : []),
  ])
  assert.deepEqual(init, { _tag: "init_ok", cells: { '["pair"]': pair } })
  assert.equal(stdout, JSON.stringify(pair) + "\n")
  assert.deepEqual(run("reopen"), { events: [["beforeOutput", prefix]], stdout })
  await inspect(completed)
  console.log(`${dir}: ${reread ? "reread" : "recovered"}, caller ${stdout.trim()}`)
  return reread
}

const observed = []
for (const schedule of ["default", "mismatch", "checkpoint"]) {
  for (const [first, second] of [["dark", "missing"], ["missing", "dark"]]) {
    observed.push(await trial(first, second, schedule))
  }
}
assert.deepEqual(observed, process.argv[2] === "--reproduce" ? [false, false, false, false, true, true] : Array(6).fill(false),
  "unexpected repeated work during creation")
