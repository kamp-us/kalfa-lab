import test from "node:test"
import assert from "node:assert/strict"
import { outcomes } from "./history.ts"

const call = (id, text = id) => ({ id, operation: "save", input: { text } })
const read = (rows, notebook = "nb") => ({ notebook, rows })
const assertUnknown = facts => assert.deepStrictEqual(outcomes("nb", facts), { kind: "unknown" })
const successRows = (m, id, text, d, a) => {
  const value = call(id, text)
  return [
    { kind: "call", message: m, call: value },
    { kind: "issued", source: m, delivery: d, call: value },
    { kind: "answer", message: a, delivery: d, call: value, reply: { ok: true }, events: [{ name: "saved", data: null }] },
    { kind: "applied", source: a },
  ]
}

test("clean empty read", () => {
  assert.deepStrictEqual(outcomes("nb", read([])), { kind: "found", notebook: "nb", calls: [] })
})

test("mixed outcomes in call order, exact JSON, null, and no mutation", () => {
  const first = call("007", "milk")
  const blank = call("blank", "")
  const third = call("7", "milk")
  const fourth = call("later", "bread")
  const rows = [
    { kind: "issued", source: "m4", delivery: 40, call: fourth },
    { kind: "call", message: "m1", call: first },
    { kind: "applied", source: "r1" },
    { kind: "issued", source: "m1", delivery: 10, call: first },
    { kind: "call", message: "m2", call: blank },
    { kind: "answer", message: "r1", delivery: 10, call: first, reply: { ok: false, error: "not a refusal" }, events: [{ name: "saved", data: { note: "milk" } }] },
    { kind: "refusal", message: "r2", delivery: 20, call: blank, reply: { ok: true } },
    { kind: "call", message: "m3", call: third },
    { kind: "issued", source: "m2", delivery: 20, call: blank },
    { kind: "applied", source: "r2" },
    { kind: "call", message: "m4", call: fourth },
    { kind: "issued", source: "m3", delivery: 30, call: third },
    { kind: "answer", message: "r3", delivery: 30, call: third, reply: null, events: [] },
    { kind: "applied", source: "r3" },
  ]
  const facts = { ...read(rows), meta: "ignored" }
  const before = structuredClone(facts)
  assert.deepStrictEqual(outcomes("nb", facts), {
    kind: "found", notebook: "nb",
    calls: [
      { ...first, outcome: { kind: "success", reply: { ok: false, error: "not a refusal" }, events: [{ name: "saved", data: { note: "milk" } }] } },
      { ...blank, outcome: { kind: "refusal", reply: { ok: true } } },
      { ...third, outcome: { kind: "success", reply: null, events: [] } },
      { ...fourth, outcome: { kind: "unanswered" } },
    ],
  })
  assert.deepStrictEqual(facts, before)
})

test("metadata outside JSON payloads is stripped", () => {
  const value = { ...call("x", "hi"), meta: "ignored" }
  const facts = {
    notebook: "nb",
    meta: "ignored",
    rows: [
      { kind: "call", message: "m", call: value, meta: "ignored" },
      { kind: "issued", source: "m", delivery: 1, call: value, meta: "ignored" },
      { kind: "answer", message: "a", delivery: 1, call: value, reply: { ok: true }, events: [{ name: "e", data: { v: 1 }, meta: "ignored" }], meta: "ignored" },
      { kind: "applied", source: "a", meta: "ignored" },
    ],
  }
  assert.deepStrictEqual(outcomes("nb", facts), {
    kind: "found", notebook: "nb",
    calls: [{ ...call("x", "hi"), outcome: { kind: "success", reply: { ok: true }, events: [{ name: "e", data: { v: 1 } }] } }],
  })
})

test("invalid, ambiguous, duplicate, and conflicting reads are unknown", () => {
  const value = call("x", "a")
  const changed = call("x", "b")
  const other = call("y", "b")
  const cases = [
    read(successRows("m", "x", "a", 1, "a"), "other"),
    { notebook: "nb", rows: [{ kind: "call", message: "m", call: { id: "x" } }] },
    { notebook: "nb", rows: [{ kind: "bogus", message: "m" }] },
    read([{ kind: "call", message: "", call: value }]),
    read([{ kind: "call", message: "m", call: value }]),
    read(successRows("m", "x", "a", 1, "a").slice(0, 3)),
    read([{ kind: "call", message: "m", call: value }, { kind: "issued", source: "m", delivery: 1, call: value }, { kind: "refusal", message: "r", delivery: 1, call: value, reply: null }]),
    read([{ kind: "call", message: "m", call: value }, { kind: "issued", source: "m", delivery: 1, call: value }, { kind: "answer", message: "a", delivery: 1, call: value, reply: null }]),
    read([...successRows("m", "x", "a", 1, "a"), { kind: "applied", source: "ghost" }]),
    read([...successRows("m", "x", "a", 1, "a"), { kind: "issued", source: "ghost", delivery: 2, call: value }]),
    read([...successRows("m", "x", "a", 1, "a"), { kind: "answer", message: "ghost", delivery: 9, call: value, reply: null, events: [] }, { kind: "applied", source: "ghost" }]),
    read([...successRows("m1", "same", "a", 1, "a1"), ...successRows("m2", "same", "b", 2, "a2")]),
    read([...successRows("m1", "x", "a", 1, "a1"), ...successRows("m2", "y", "b", 1, "a2")]),
    read([...successRows("m", "x", "a", 1, "a"), { kind: "issued", source: "m", delivery: 1, call: value }]),
    read([...successRows("m", "x", "a", 1, "a"), { kind: "applied", source: "a" }]),
    read([{ kind: "call", message: "m", call: value }, { kind: "issued", source: "m", delivery: 1, call: changed }, { kind: "answer", message: "a", delivery: 1, call: value, reply: null, events: [] }, { kind: "applied", source: "a" }]),
    read([{ kind: "call", message: "m", call: value }, { kind: "issued", source: "m", delivery: 1, call: value }, { kind: "answer", message: "a", delivery: 1, call: changed, reply: null, events: [] }, { kind: "applied", source: "a" }]),
    read([{ kind: "call", message: "m1", call: value }, { kind: "issued", source: "m1", delivery: 1, call: value }, { kind: "answer", message: "m2", delivery: 1, call: value, reply: null, events: [] }, { kind: "applied", source: "m2" }, { kind: "call", message: "m2", call: other }, { kind: "issued", source: "m2", delivery: 2, call: other }, { kind: "answer", message: "a2", delivery: 2, call: other, reply: null, events: [] }, { kind: "applied", source: "a2" }]),
    read([{ kind: "call", message: "m", call: value }, { kind: "issued", source: "m", delivery: 1, call: value }, { kind: "answer", message: "a1", delivery: 1, call: value, reply: { ok: true }, events: [] }, { kind: "refusal", message: "a2", delivery: 1, call: value, reply: null }, { kind: "applied", source: "a1" }, { kind: "applied", source: "a2" }]),
  ]
  for (const d of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    cases.push(read([{ kind: "call", message: "m", call: value }, { kind: "issued", source: "m", delivery: d, call: value }]))
  }
  for (const facts of cases) assertUnknown(facts)
})
