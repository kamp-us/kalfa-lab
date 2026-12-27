import assert from "node:assert/strict"
import { appendFileSync, readFileSync } from "node:fs"
import { defineMachine, deliveryIdOf } from "@kampus/tea"
import { Cmd, run } from "@kampus/tea/effect"
import { fileJournal } from "@kampus/tea/node"
import { eventSourcedStore } from "@kampus/tea/persistence"
import { Effect, Schema } from "effect"

const [, , interval, action] = process.argv
const trace = (event: unknown) => appendFileSync("trace", JSON.stringify(event) + "\n")
const State = Schema.Struct({ applied: Schema.Int })
const Work = Schema.TaggedStruct("work", {})
const Part = Schema.TaggedStruct("part", { value: Schema.String })
const machine = defineMachine({
  types: { model: {} as typeof State.Type, cmd: {} as typeof Work.Type, msg: {} as typeof Part.Type },
  init: loaded => loaded ? [loaded, []] : [{ applied: 0 }, [Work.make({})]],
  // Make checkpoints observable without retaining the answers in application state.
  update: { part: state => [{ applied: state.applied + 1 }, []] },
})

function validator<S extends Schema.Top>(schema: S) {
  const valid = Schema.is(schema)
  return { safeParse: (data: unknown) => valid(data) ? { success: true, data } as const : { success: false } as const }
}
const journal = fileJournal("book", { fenced: true })
let checkpoint: number | null = null
const store = eventSourcedStore({
  ...journal,
  appendFenced: async (key, rows, expected) => {
    const result = await journal.appendFenced(key, rows, expected)
    if (result._tag === "appended") {
      for (const entry of result.entries) {
        if (JSON.parse(entry.record).snapshot) checkpoint = entry.seq
      }
    }
    return result
  },
}, {
  key: "trial", fenced: true, snapshotEvery: Number(interval),
  state: validator(State), message: validator(Part), command: validator(Work),
})
const read = (part: number) => {
  const value = readFileSync(`input-${part}`, "utf8")
  trace({ read: part, value })
  return value
}

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const handle = yield* run(machine, {
    store,
    onError: error => { throw error },
    interpret: {
      work: (_, ctx?: unknown) => Effect.gen(function* () {
        const delivery = deliveryIdOf(ctx)
        const answers = Cmd.answers<typeof Part.Type>(ctx)
        assert(delivery !== undefined && answers)
        const writtenBeforeLookup = checkpoint
        const kept = []
        for (const part of [1, 2, 3]) {
          const result = yield* answers.kept(part)
          kept.push({ part, result: result === undefined ? null : Schema.decodeUnknownSync(Part)(result) })
        }
        trace({ delivery, writtenBeforeLookup, kept })
        if (action === "inspect") {
          // Measure retry cost separately. Do not resubmit or repair the missing result.
          for (const { part, result } of kept) if (part !== 3 && result === null) read(part)
          process.exit(19)
        }
        const part = Number(action)
        assert(part === 1 || part === 2)
        assert.equal(kept[part - 1].result, null)
        yield* answers.save({ _tag: "part", value: read(part) }, part)
        process.exit(16 + part) // Deliberately leave this same delivery unfinished.
      }),
    },
  })
  yield* handle.ready
  throw new Error("The pending command didn't run")
})))
