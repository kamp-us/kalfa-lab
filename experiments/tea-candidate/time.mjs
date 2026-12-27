import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileJournal } from "@kampus/tea/node"

const worker = resolve("watch.ts")
const bytes = readFileSync("changes.txt")
assert.equal(createHash("sha256").update(bytes).digest("hex"),
  "dbc8e4984398f0167290c4a6fa9f0b7803112bff4b91b4f9db443e2199f1b9f8", "unexpected Lab history")
const paths = bytes.toString().trimEnd().split("\n")
const folders = ["packages/program/", "examples/notes/"]
const included = paths.filter(path => /^(packages\/program|examples\/notes)\//.test(path))
const expected = [...new Set(included)].map(path => [path, included.filter(p => p === path).length]).sort()
assert.deepEqual([paths.length, included.length, expected.length], [266, 49, 39])

async function inspect(dir) {
  const log = await fileJournal(`${dir}/book`, { fenced: true }).read('["Watch","log"]', 0)
  assert.equal(log._tag, "read")
  return log.entries.map(entry => entry.record)
}

// Identify the copied journal by its contents, independently of the seed label.
// These are the positions for this build at its default checkpoint interval.
const layouts = {
  before:  { saved: 536, applied: 537, through: [200, 400] },
  applied: { saved: 4, applied: 5, through: [103, 203] },
  pending: { saved: 4, applied: 271, through: [102, 202] },
}
function checkLayout(schedule, lines) {
  const frames = lines.map(line => JSON.parse(line))
  assert.equal(frames.length, 538)
  const { saved, applied, through } = layouts[schedule]
  const first = frames[saved - 1].record
  assert.deepEqual(first.msg, { _tag: "folder", path: folders[0] }, "wrong first folder position")
  assert.equal(frames[applied - 1].record.sourceId, first.id, "wrong first application position")
  const checkpoints = frames.filter(frame => frame.snapshot)
  assert.deepEqual(checkpoints.map(frame => frame.snapshot.through), through, "wrong checkpoint coverage")
  for (const frame of checkpoints) {
    const source = frames[frame.snapshot.through - 1].record
    assert.equal(frame.record.sourceId, source.id)
    assert.deepEqual(frame.snapshot.state.folders, schedule === "before" ? [] : [folders[0]])
  }
}

async function prepare(schedule) {
  mkdirSync(schedule)
  const phase = (name, status) => {
    const child = spawnSync(process.execPath, [worker, name, schedule], {
      cwd: schedule, timeout: 45000, encoding: "utf8",
    })
    assert.ifError(child.error)
    assert.equal(child.status, status, `${schedule} ${name}: ${child.stderr}`)
    assert.equal(child.stdout, "")
  }
  for (const [i, folder] of folders.entries()) writeFileSync(`${schedule}/folder-${i + 1}`, folder)
  phase("start", 17)
  unlinkSync(`${schedule}/folder-1`)
  const saved = await inspect(schedule)
  const rows = saved.map(line => JSON.parse(line).record)
  const owed = rows.flatMap(row => row.owed ?? [])
  assert.equal(owed.length, 1)
  const delivery = owed[0].id
  assert(Number.isSafeInteger(delivery) && delivery > 0)
  const answer = id => JSON.stringify(["answer", delivery, "part", id])
  assert.equal(rows.at(-1).id, answer(1))
  assert.deepEqual(rows.at(-1).msg, { _tag: "folder", path: folders[0] })
  if (schedule === "applied") phase("apply", 19)
  const prefix = await inspect(schedule)
  assert.deepEqual(prefix.slice(0, saved.length), saved)
  assert.deepEqual(prefix.slice(saved.length).map(line => JSON.parse(line).record.sourceId),
    schedule === "applied" ? [answer(1)] : [])
  if (schedule !== "before") phase("queue", 0)
  const queued = await inspect(schedule)
  assert.deepEqual(queued.slice(0, prefix.length), prefix)
  assert.deepEqual(queued.slice(prefix.length).map(line => JSON.parse(line).record.msg.path),
    schedule === "before" ? [] : paths)
  phase("second", 18)
  unlinkSync(`${schedule}/folder-2`)
  const journal = await inspect(schedule)
  assert.deepEqual(journal.slice(0, queued.length), queued)
  checkLayout(schedule, journal)
  const frames = journal.map(line => JSON.parse(line))
  const records = frames.map(f => f.record)
  const messages = records.filter(r => r._tag === "message")
  const applied = records.filter(r => r._tag === "applied")
  assert.deepEqual(messages.filter(r => r.msg._tag === "changed").map(r => r.msg.path), paths)
  assert.deepEqual(applied.map(r => r.sourceId), messages.slice(0, -1).map(r => r.id))
  assert.equal(records.at(-1).id, answer(2))
  assert.deepEqual(records.at(-1).msg, { _tag: "folder", path: folders[1] })
  assert(!records.some(r => r._tag === "confirmed"))
  const checkpoints = frames.filter(f => f.snapshot).map(f => f.snapshot.through)
  console.log(JSON.stringify({ schedule, checkpoints, entries: journal.length }))
  return { journal, delivery, last: answer(2) }
}

// Stop on receipt, not on process exit. Accept a time only after validating
// the full response, successful exit, original journal and exact new suffix.
async function measure(schedule, round, seed) {
  const cwd = `${round}-${schedule}`
  cpSync(schedule, cwd, { recursive: true, errorOnExist: true, force: false })
  const copy = await inspect(cwd)
  assert.deepEqual(copy, seed.journal)
  checkLayout(schedule, copy)
  const start = performance.now()
  const child = spawn(process.execPath, [worker, "resume", schedule], { cwd, timeout: 45000 })
  let line = "", error = "", received
  child.stdout.setEncoding("utf8").on("data", text => {
    line += text
    if (line.includes("\n")) received ??= performance.now()
  })
  child.stderr.setEncoding("utf8").on("data", text => { error += text })
  const status = await new Promise((resolve, reject) => child.on("error", reject).on("close", resolve))
  assert.equal(status, 0, error)
  assert(received && line.endsWith("\n") && line.split("\n").length === 2, "expected one complete reply")
  const { elapsed, ...reply } = JSON.parse(line)
  assert.deepEqual(reply, { delivery: seed.delivery, recovered: folders, folders, matches: expected })
  assert(Number.isFinite(elapsed) && elapsed > 0 && elapsed <= received - start)
  const after = await inspect(cwd)
  assert.deepEqual(after.slice(0, seed.journal.length), seed.journal)
  const suffix = after.slice(seed.journal.length).map(line => JSON.parse(line).record)
  assert.deepEqual(suffix.map(row => row._tag), ["applied", "confirmed"])
  assert.equal(suffix[0].sourceId, seed.last)
  assert.equal(suffix[1].event.id, seed.delivery)
  return { launchMs: received - start, openMs: elapsed }
}

const schedules = ["before", "applied", "pending"]
const seeds = new Map()
for (const name of schedules) seeds.set(name, await prepare(name))
const observations = []
for (const first of schedules) {
  const rest = schedules.filter(s => s !== first)
  for (const order of [[first, ...rest], [first, ...rest.toReversed()]]) {
    const round = observations.length / 3 + 1
    for (const schedule of order) {
      const sample = { round, schedule, ...await measure(schedule, round, seeds.get(schedule)) }
      observations.push(sample)
      console.log(JSON.stringify(sample))
    }
  }
}
assert.equal(observations.length, 18)
const orders = Array.from({ length: 6 }, (_, i) => observations.filter(s => s.round === i + 1).map(s => s.schedule))
for (const order of orders) assert.deepEqual(order.toSorted(), schedules.toSorted())
assert.equal(new Set(orders.map(order => order.join())).size, 6)
for (const schedule of schedules) {
  const samples = observations.filter(s => s.schedule === schedule)
  assert.equal(samples.length, 6)
  const median = key => {
    const sorted = samples.map(s => s[key]).sort((a, b) => a - b)
    return ((sorted[2] + sorted[3]) / 2).toFixed(1)
  }
  console.log(`${schedule}: median launch to reply ${median("launchMs")} ms, journal open through result ${median("openMs")} ms`)
}
