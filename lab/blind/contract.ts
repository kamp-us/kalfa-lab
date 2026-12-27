import { Schema } from "effect"

const Text = Schema.String.check(Schema.isMaxLength(64))
const Id = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 99 }))
const Note = Schema.Struct({ id: Id, text: Text })
const Action = Schema.Union([
  Schema.Tuple([Schema.Literal("save"), Text]),
  Schema.Tuple([Schema.Literal("archive"), Id]),
  Schema.Tuple([Schema.Literal("search"), Text]),
  Schema.Tuple([Schema.Literal("active")]),
])
const Step = Schema.Union([Action, Schema.Tuple([Schema.Literal("reopen")])])
const Reply = Schema.Union([Note, Schema.Array(Note), Schema.Null,
  Schema.TaggedStruct("InvalidNote", {}), Schema.TaggedStruct("NotActive", { id: Id })])
const Plan = Schema.Struct({ steps: Schema.Array(Step), expect: Reply })
const decode = Schema.decodeUnknownSync(Plan, { onExcessProperty: "error" })
export type Plan = typeof Plan.Type
export type Action = typeof Action.Type
export type Observation = {
  readonly outcome: "Success" | "Failure"
  readonly reply: typeof Reply.Type
  readonly active: readonly (typeof Note.Type)[]
}

export function parse(answer: string) {
  try {
    const plan = decode(JSON.parse(answer))
    const { steps } = plan
    if (!steps.length || steps.length > 6 || steps.at(-1)![0] === "reopen") return
    if (steps.filter(([op]) => op === "reopen").length > 1) return
    return plan
  } catch { return }
}

// Independent of Notes, the host and the worker's prediction. Reopening preserves state.
export function expected({ steps }: Plan) {
  let next = 7
  let active: (typeof Note.Type)[] = []
  const observations: Observation[] = []
  const commits = []
  for (const [index, step] of steps.entries()) {
    if (step[0] === "reopen") continue
    const [operation, arg] = step
    let reply: typeof Reply.Type
    const writes: Record<string, unknown> = {}
    const events = []
    switch (operation) {
      case "active": reply = active; break
      case "search": reply = active.filter(n => n.text.indexOf(arg) >= 0); break
      case "save": {
        if (!arg.trim()) { reply = { _tag: "InvalidNote" }; break }
        reply = { id: next++, text: arg }
        active = [...active, reply]
        writes['["ids"]'] = next
        writes['["notes"]'] = active
        events.push({ _tag: "event", name: "saved", data: reply })
        break
      }
      case "archive": {
        const remaining = active.filter(n => n.id !== arg)
        if (remaining.length === active.length) { reply = { _tag: "NotActive", id: arg }; break }
        reply = null
        active = remaining
        writes['["notes"]'] = active
        events.push({ _tag: "event", name: "archived", data: { id: arg } })
        break
      }
    }
    const failed = reply !== null && "_tag" in reply
    observations.push({ outcome: failed ? "Failure" : "Success", reply, active })
    if (operation !== "active") commits.push({
      id: String(index + 1), operation,
      input: operation === "archive" ? { id: arg } : { text: arg },
      result: failed ? { _tag: "declined", reply } : { writes, events, reply },
    })
  }
  return { observations, commits }
}
