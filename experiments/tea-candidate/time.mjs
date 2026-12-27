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
  waiting: { saved: 4, applied: 5, through: [] },
}
function checkCheckpoints(frames, through) {
  const checkpoints = frames.filter(frame => frame.snapshot)
  assert.deepEqual(checkpoints.map(frame => frame.snapshot.through), through, "wrong checkpoint coverage")
  for (const { record, snapshot } of checkpoints) {
    const source = frames[snapshot.through - 1].record
    assert.equal(source._tag, "message")
    assert.equal(record._tag, "applied")
    assert.equal(record.sourceId, source.id)
    const state = { folders: [], counts: {} }
    for (const { record: { msg } } of frames.slice(0, snapshot.through)) {
      if (msg?._tag === "folder") state.folders.push(msg.path)
      if (msg?._tag === "changed") state.counts[msg.path] = (state.counts[msg.path] ?? 0) + 1
    }
    assert.deepEqual(snapshot.state, state)
  }
}

function checkLayout(schedule, lines, delivery) {
  const frames = lines.map(line => JSON.parse(line))
  const records = frames.map(f => f.record)
  const waiting = schedule === "waiting"
  assert.equal(records.length, waiting ? 272 : 538)
  const { saved, applied, through } = layouts[schedule]
  const first = records[saved - 1]
  const second = records[waiting ? 5 : 537]
  assert.deepEqual(first.msg, { _tag: "folder", path: folders[0] }, "wrong first folder position")
  assert.equal(records[applied - 1].sourceId, first.id, "wrong first application position")
  assert.deepEqual(second.msg, { _tag: "folder", path: folders[1] }, "wrong second folder position")
  assert.equal(second.id, JSON.stringify(["answer", delivery, "part", 2]))
  const messages = records.filter(r => r._tag === "message")
  const ids = messages.map(r => r.id)
  assert.equal(ids.length, paths.length + 3) // begin, two folders and every change
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(messages.filter(r => r.msg._tag === "changed").map(r => r.msg.path), paths)
  if (waiting) assert.deepEqual(records.slice(6).map(r => r.id), paths.map((_, i) => JSON.stringify(["caller", i])))
  const done = waiting ? 2 : paths.length + 2 // begin and folder 1, plus any earlier work
  assert.deepEqual(records.filter(r => r._tag === "applied").map(r => r.sourceId), ids.slice(0, done))
  assert(!records.some(r => r._tag === "confirmed"))
  checkCheckpoints(frames, through)
  return ids.slice(done)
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
  const queue = async prior => {
    phase("queue", 0)
    const queued = await inspect(schedule)
    assert.deepEqual(queued.slice(0, prior.length), prior)
    assert.deepEqual(queued.slice(prior.length).map(line => JSON.parse(line).record.msg.path), paths)
    return queued
  }
  const prior = schedule === "applied" || schedule === "pending" ? await queue(prefix) : prefix
  phase("second", 18)
  unlinkSync(`${schedule}/folder-2`)
  const second = await inspect(schedule)
  assert.deepEqual(second.slice(0, prior.length), prior)
  assert.equal(JSON.parse(second.at(-1)).record.id, answer(2))
  const journal = schedule === "waiting" ? await queue(second) : second
  checkLayout(schedule, journal, delivery)
  const checkpoints = journal.map(line => JSON.parse(line)).filter(f => f.snapshot).map(f => f.snapshot.through)
  console.log(JSON.stringify({ schedule, checkpoints, entries: journal.length }))
  return { journal, delivery }
}

// Stop on receipt, not on process exit. Accept a time only after validating
// the full response, successful exit, original journal and exact new suffix.
async function measure(schedule, round, seed) {
  const cwd = `${round}-${schedule}`
  cpSync(schedule, cwd, { recursive: true, errorOnExist: true, force: false })
  const copy = await inspect(cwd)
  assert.deepEqual(copy, seed.journal)
  const pending = checkLayout(schedule, copy, seed.delivery)
  const start = performance.now()
  const child = spawn(process.execPath, [worker, "resume", schedule, ...process.argv.slice(2)], { cwd, timeout: 45000 })
  let line = "", error = "", received
  child.stdout.setEncoding("utf8").on("data", text => {
    line += text
    if (line.includes("\n")) received ??= performance.now()
  })
  child.stderr.setEncoding("utf8").on("data", text => { error += text })
  const status = await new Promise((resolve, reject) => child.on("error", reject).on("close", resolve))
  assert.equal(status, 0, error)
  assert(received && line.endsWith("\n") && line.split("\n").length === 2, "expected one complete reply")
  const { elapsed, total, ...reply } = JSON.parse(line)
  assert.deepEqual(reply, { delivery: seed.delivery, recovered: folders, folders, matches: expected })
  assert.equal(total, catchUp ? paths.length : undefined, "wrong change count at reply")
  assert(Number.isFinite(elapsed) && elapsed > 0 && elapsed <= received - start)
  const after = await inspect(cwd)
  assert.deepEqual(after.slice(0, seed.journal.length), seed.journal)
  const frames = after.map(line => JSON.parse(line))
  const suffix = frames.slice(seed.journal.length).map(f => f.record)
  assert.deepEqual(suffix.pop(), { _tag: "confirmed", event: { _tag: "effect_confirmed", id: seed.delivery } })
  assert.deepEqual(suffix.map(r => [r._tag, r.sourceId]), pending.map(id => ["applied", id]))
  // The waiting worker crosses its first two default checkpoints on this restart.
  checkCheckpoints(frames, schedule === "waiting" ? [103, 203] : layouts[schedule].through)
  return { launchMs: received - start, openMs: elapsed, total }
}

const catchUp = process.argv[2] === "--catch-up"
const schedules = catchUp ? ["before", "waiting"] : ["before", "applied", "pending"]
const seeds = new Map()
for (const name of schedules) seeds.set(name, await prepare(name))
const rounds = catchUp
  ? Array.from({ length: 6 }, (_, i) => i % 2 ? schedules.toReversed() : schedules)
  : schedules.flatMap(first => {
      const rest = schedules.filter(s => s !== first)
      return [[first, ...rest], [first, ...rest.toReversed()]]
    })
async function collect(rounds) {
  const observations = []
  for (const [i, order] of rounds.entries()) {
    const round = i + 1
    for (const schedule of order) {
      const sample = { round, schedule, ...await measure(schedule, round, seeds.get(schedule)) }
      observations.push(sample)
      console.log(JSON.stringify(sample))
    }
  }
  return observations
}
const observations = await collect(rounds)
assert.equal(observations.length, catchUp ? 12 : 18)
const orders = Array.from({ length: 6 }, (_, i) => observations.filter(s => s.round === i + 1).map(s => s.schedule))
for (const order of orders) assert.deepEqual(order.toSorted(), schedules.toSorted())
if (catchUp) {
  for (const [i, order] of orders.entries()) assert.equal(order[0], i % 2 ? "waiting" : "before")
} else assert.equal(new Set(orders.map(order => order.join())).size, 6)
for (const schedule of schedules) {
  const samples = observations.filter(s => s.schedule === schedule)
  assert.equal(samples.length, 6)
  const median = key => {
    const sorted = samples.map(s => s[key]).sort((a, b) => a - b)
    return ((sorted[2] + sorted[3]) / 2).toFixed(1)
  }
  console.log(`${schedule}: median launch to reply ${median("launchMs")} ms, journal open through result ${median("openMs")} ms`)
}
