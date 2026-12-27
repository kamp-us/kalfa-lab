import { isDeepStrictEqual as same } from "node:util"
import { Schema } from "effect"
import { Notes } from "../../examples/notes/find/Notes.ts"
import type { Rows } from "./challenge.ts"
import type { Trial } from "./observe.ts"

const active = Notes.outputs.active
const snapshot = Schema.Struct({ sequence: Schema.Int, rows: active })
const origin = { run: Schema.NonEmptyString, call: Schema.String }
const delivery = Schema.Struct({ ...origin, ...snapshot.fields })
const recording = Schema.Struct({
  trial: Schema.Struct({ pair: Schema.NonEmptyString, text: Schema.String, archive: Schema.Int }),
  start: active,
  windows: Schema.Array(Schema.Struct({
    ...origin, deliveries: Schema.Array(delivery), end: snapshot,
  })),
  reply: Schema.optional(active),
})
const stages = ["held", "archived", "released", "refused", "saved"]
const start = [{ id: 7, text: "cart" }, { id: 8, text: "login" }]

// Preserve A -> B -> A, but ignore A -> A. A lost repeat is still a gap.
function inspect(trial: Trial, side: "baseline" | "search", data: unknown) {
  if (!Schema.is(recording)(data) || !same(data.trial, trial)) return
  if (!same(data.windows.map(w => w.call), stages)) return
  let last = { sequence: 0, rows: data.start }
  const windows: Rows[][] = []
  const ends: Rows[] = []
  for (const { run, call, deliveries, end } of data.windows) {
    if (run !== `${trial.pair}/${side}`) return
    const changes: Rows[] = []
    for (const item of deliveries) {
      if (item.run !== run || item.call !== call || item.sequence !== last.sequence + 1) return
      if (!same(last.rows, item.rows)) changes.push(item.rows)
      last = { sequence: item.sequence, rows: item.rows }
    }
    if (!same(last, end)) return
    windows.push(changes)
    ends.push(end.rows)
  }
  return { windows, ends, start: data.start, reply: data.reply }
}

export function check(trial: Trial, without: unknown, withSearch: unknown) {
  const a = inspect(trial, "baseline", without), b = inspect(trial, "search", withSearch)
  if (!a || !b || a.reply !== undefined || b.reply === undefined || !same(a.start, b.start)) {
    return { kind: "inconclusive" } as const
  }
  const remaining = start.filter(row => row.id !== trial.archive)
  const saved = [...remaining, { id: 9, text: "login" }]
  const progress = (ends: Rows[]) => same(ends.slice(1), [remaining, remaining, remaining, saved])
  return {
    kind: "scored",
    final: same(a.ends.at(-1), b.ends.at(-1)),
    sequence: same(a.windows.flat(), b.windows.flat()),
    timed: same(a.windows, b.windows),
    single: same(b.start, start) && same(b.windows, [[], [remaining], [], [], [saved]]),
    progress: same(a.start, start) && progress(a.ends) && progress(b.ends),
    reply: same(b.reply, start.filter(row => row.text.includes(trial.text))),
  } as const
}
