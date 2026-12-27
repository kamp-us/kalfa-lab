import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileJournal } from "@kampus/tea/node"

const path = "theme.txt"
const cover = { role: "cover", theme: "light" }
const preview = { role: "preview", theme: "dark" }
const dark = { role: "final", theme: "dark" }
const blue = { role: "final", theme: "blue" }
const outcome = value => ({ _tag: "success", value })
const answer = (mode, { role, theme }) => ({
  _tag: "tool_answer", name: mode === "named" && role === "preview" ? "PreviewTheme" : "ReadTheme",
  input: { path }, outcome: outcome(theme),
})
const change = (dir, theme) => writeFileSync(`${dir}/${path}`, theme)
const mismatch = "Tool input changed during creation"
const unused = "Saved Tool call missing during creation"

// Check the journal separately from what each role saw. A saved Tool answer
// contains no page role. Only init_ok has the finished author's list.
async function inspect(dir, prior, answers, applied, pages) {
  const result = await fileJournal(`${dir}/book`, { fenced: true }).read('["Book","log"]', 0)
  assert.equal(result._tag, "read")
  const lines = result.entries.map(e => e.record)
  assert.deepEqual(lines.slice(0, prior.length), prior)
  const frames = lines.map(line => JSON.parse(line))
  const rows = frames.map(f => f.record)
  const birth = rows[0]
  assert.equal(birth._tag, "birth")
  assert.equal(birth.state.cells, null)
  assert.equal(birth.owed.length, 1)
  assert.equal(birth.owed[0].effect._tag, "init")
  const id = birth.owed[0].id
  assert(Number.isSafeInteger(id) && id > 0)
  const ids = answers.map((_, i) => JSON.stringify(["answer", id, "part", i + 1]))
  const cells = { '["pages"]': pages }
  const messages = [...answers]
  if (pages) {
    messages.push({ _tag: "init_ok", cells })
    ids.push(JSON.stringify(["answer", id, 0]))
  }
  const sent = rows.filter(r => r._tag === "message")
  assert.deepEqual(sent.map(m => m.id), ids)
  assert.deepEqual(sent.map(m => m.msg), messages)
  assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), pages ? [id] : [])
  assert.equal(rows.length, 1 + messages.length + applied + Number(!!pages))
  const sources = ids.slice(0, applied)
  assert.deepEqual(rows.filter(r => r._tag === "applied").map(r => r.sourceId), sources)
  const snapshots = frames.filter(f => f.snapshot)
  // The last Tool and init_ok may both be saved before either is applied.
  assert.deepEqual(frames.map(f => f.seq), frames.map((_, i) => i + 1))
  assert.deepEqual(snapshots.map(f => f.snapshot.through), sources.map(id =>
    frames.find(f => f.record._tag === "message" && f.record.id === id).seq))
  for (const { seq, record, snapshot } of snapshots) {
    assert.equal(record._tag, "applied")
    assert(snapshot.through < seq)
    const source = rows[snapshot.through - 1]
    assert.equal(source._tag, "message")
    assert.equal(record.sourceId, source.id)
    assert.deepEqual(snapshot.state, { ...birth.state, cells: source.msg._tag === "init_ok" ? cells : null })
  }
  return lines
}

async function open(dir, mode, setting, seed, expected) {
  const { lines, answers } = seed
  const { received, stop, refused, reopen } = expected
  const trace = `${dir}/trace`
  writeFileSync(trace, "")
  const child = spawnSync(process.execPath, [resolve("attempt.ts"), mode, setting, stop ?? "none"], {
    cwd: dir, timeout: 10000, encoding: "utf8", env: { ...process.env, CHECKPOINT: "second" },
  })
  assert.ifError(child.error)
  assert.equal(child.status, stop ? 17 : 0, `${dir}: ${child.stderr}`)
  const events = readFileSync(trace, "utf8").trim().split("\n").map(line => JSON.parse(line))
  assert.deepEqual(events.shift(), ["start", mode, setting, lines], `${dir}: wrong starting journal or setting`)
  const work = []
  const kept = [...answers]
  if (!reopen) {
    for (const n of [1, 2, 3]) work.push(["lookup", n, answers[n - 1] ?? null])
    for (const [i, page] of received.entries()) {
      work.push(["ask", page.role])
      if (i >= answers.length) {
        work.push(["read", path], ["saved", i + 1, outcome(page.theme)])
        kept.push(answer(mode, page))
      }
      work.push(["received", page.role, page.theme], ["stage", received.slice(0, i + 1)])
    }
    if (refused === mismatch) work.push(["ask", setting === "on" ? "preview" : "final"])
    if (refused) work.push(["refused", refused])
  }
  const ready = !stop && !refused
  const applied = stop ? kept.length - 1 : kept.length + Number(ready)
  const after = await inspect(dir, lines, kept, applied, ready ? received : undefined)
  if (reopen) assert.deepEqual(after, lines)
  if (ready) work.push(["beforeOutput", after])
  assert.deepEqual(events, work, `${dir}: wrong recipient, work or refusal`)
  assert.equal(child.stdout, ready ? JSON.stringify(received) + "\n" : "")
  return { lines: after, answers: kept, delivered: events.filter(e => e[0] === "received").map(e => e.slice(1)) }
}

async function trial(mode, original, count) {
  const dir = `${mode}-${original}-${count}`
  mkdirSync(dir)
  const middle = original === "on" ? preview : dark
  change(dir, "light")
  let seed = await open(dir, mode, original, { lines: [], answers: [] }, { received: [cover], stop: "cover" })
  change(dir, "dark")
  seed = await open(dir, mode, original, seed, { received: [cover, middle], stop: middle.role })
  if (count === 3) {
    change(dir, "blue")
    seed = await open(dir, mode, original, seed, { received: [cover, preview, blue], stop: "final" })
  }
  const normal = original === "on" ? [cover, preview, blue] : [cover, dark]
  for (const setting of [original, original === "on" ? "off" : "on"]) {
    const copy = `${dir}/resume-${setting}`
    mkdirSync(copy)
    cpSync(`${dir}/book`, `${copy}/book`, { recursive: true })
    change(copy, "blue")
    // Keep the specific negative results executable, not a rule that any failure is fine.
    const changed = setting !== original
    const refused = !changed ? undefined : mode === "named" ? mismatch : count === 3 ? unused : undefined
    const received = !changed ? normal : refused === mismatch ? [cover] : setting === "on" ? [cover, preview, blue] : [cover, dark]
    let session = await open(copy, mode, setting, seed, { received, refused })
    const initial = JSON.stringify(session.delivered)
    if (refused) session = await open(copy, mode, original, session, { received: normal })
    unlinkSync(`${copy}/${path}`)
    await open(copy, mode, refused ? original : setting, session, { received: refused ? normal : received, reopen: true })
    console.log(`${dir} -> ${setting}: ${initial} ${refused ? `${refused}; restored` : "ready"}; reopened without file`)
  }
}

for (const mode of ["shared", "named"]) {
  await trial(mode, "on", 2)
  await trial(mode, "off", 2)
  await trial(mode, "on", 3)
}
