import assert from "node:assert/strict"
import { fileJournal } from "@kampus/tea/node"

// Check the journal separately from what each role saw. A saved Tool answer
// contains no page role. Only init_ok has the finished author's list.
export async function inspect(dir, prior, answers, applied, pages) {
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
