import assert from "node:assert/strict"

const source = "theme.txt"
export const event = (name: string, data: unknown) => [{ _tag: "event", name, data }]
export type Call = [id: string, operation: string, input: unknown, reply: unknown, events: unknown[] | "declined"]

export function checkLog(lines: string[], theme: string, plan: Call[]) {
  const rows = lines.map(line => JSON.parse(line).record)
  const birth = rows[0]
  assert.equal(birth._tag, "birth")
  assert.equal(birth.state.cells, null)
  assert.equal(birth.owed.length, 1)
  assert.equal(birth.owed[0].effect._tag, "init")
  const init = birth.owed[0].id
  assert(Number.isSafeInteger(init) && init > 0)
  const messages = rows.filter(r => r._tag === "message")
  assert.equal(messages.length, 2 + 2 * plan.length)
  assert.deepEqual(messages.slice(0, 2).map(m => JSON.parse(m.id)), [["answer", init, "part", 1], ["answer", init, 0]])
  const outcome = theme === "dark" ? { _tag: "success", value: "dark" }
    : { _tag: "failure", value: { _tag: "NoTheme", path: source } }
  assert.deepEqual(messages[0].msg, { _tag: "tool_answer", name: "ReadTheme", input: { path: source }, outcome })
  assert.deepEqual(messages[1].msg, { _tag: "init_ok", cells: { '["theme"]': theme } })
  const applied = rows.filter(r => r._tag === "applied")
  assert.deepEqual(applied.map(r => r.sourceId), messages.map(m => m.id))
  const deliveries = [init]
  for (const [i, [id, operation, input, reply, events]] of plan.entries()) {
    const at = 2 + i * 2
    const call = messages[at], answer = messages[at + 1]
    assert.deepEqual(call.msg, { _tag: "call", id, operation, input })
    const [owed] = applied[at].owed
    assert(Number.isSafeInteger(owed.id) && owed.id > 0)
    deliveries.push(owed.id)
    assert.deepEqual(JSON.parse(answer.id), ["answer", owed.id, 0])
    const { cmd } = answer.msg
    assert.deepEqual(cmd, owed.effect)
    assert.deepEqual([cmd.id, cmd.operation, cmd.input], [id, operation, input])
    if (events === "declined") {
      assert.equal(answer.msg._tag, "step_err")
      assert.deepEqual(answer.msg.error, { _tag: "declined", reply })
    } else {
      assert.equal(answer.msg._tag, "step_ok")
      assert.deepEqual(answer.msg.value.reply, reply)
      assert.deepEqual(answer.msg.value.events, events, `events at ${id}`)
      if (operation === "search") assert.deepEqual(answer.msg.value.writes, {})
    }
  }
  assert.equal(new Set(deliveries).size, deliveries.length)
  assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), deliveries)
  assert.equal(lines.length, 1 + messages.length + applied.length + deliveries.length)
}
