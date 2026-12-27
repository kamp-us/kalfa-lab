import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { defineMachine, deliveryIdOf } from "@kampus/tea"
import { Cmd, recover, run } from "@kampus/tea/effect"
import { fileJournal } from "@kampus/tea/node"
import { eventSourcedStore } from "@kampus/tea/persistence"
import { Effect, Schema } from "effect"

const Model = Schema.Struct({
  folders: Schema.Array(Schema.String),
  counts: Schema.Record(Schema.String, Schema.Int),
})
const Import = Schema.TaggedStruct("load", {})
const Folder = Schema.TaggedStruct("folder", { path: Schema.String })
const Msg = Schema.Union([
  Schema.TaggedStruct("begin", {}), Folder, Schema.TaggedStruct("changed", { path: Schema.String }),
])
const watch = defineMachine({
  types: { model: {} as typeof Model.Type, cmd: {} as typeof Import.Type, msg: {} as typeof Msg.Type },
  init: loaded => [loaded ?? { folders: [], counts: {} }, []],
  update: {
    begin: state => [state, [Import.make({})]],
    folder: (s, { path }) => [{ ...s, folders: [...s.folders, path] }, []],
    changed: (s, { path }) => [{ ...s, counts: { ...s.counts, [path]: (s.counts[path] ?? 0) + 1 } }, []],
  },
})
function validator<S extends Schema.Top>(schema: S) {
  const valid = Schema.is(schema)
  return { safeParse: (data: unknown) => valid(data) ? { success: true, data } as const : { success: false } as const }
}

const [, , phase, schedule] = process.argv
const changes = () => readFileSync("../changes.txt", "utf8").trimEnd().split("\n")
const start = performance.now()
const store = eventSourcedStore(fileJournal("book", { fenced: true }), {
  key: "Watch", fenced: true,
  state: validator(Model), command: validator(Import), message: validator(Msg),
})
if (phase === "queue") {
  for (const [i, path] of changes().entries()) {
    const { appended } = await store.appendMessage({
      _tag: "message", id: JSON.stringify(["caller", i]), at: Date.now(), msg: { _tag: "changed", path },
    })
    assert(appended)
  }
} else {
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    let delivery: number | undefined
    const recovered: string[] = []
    const handle = yield* run(watch, {
      store, onError: error => { throw error },
      interpret: {
        load: recover((_: typeof Import.Type, ctx?: unknown) => Effect.gen(function* () {
          assert.equal(delivery, undefined)
          delivery = deliveryIdOf(ctx)
          const answers = Cmd.answers<typeof Folder.Type>(ctx)
          assert(answers)
          for (const id of [1, 2]) {
            const kept = yield* answers.kept(id)
            if (kept) {
              recovered.push(kept.path)
              continue
            }
            if (phase === "apply" && id === 2) process.exit(19)
            // The parent removes each file after its first successful save.
            const path = readFileSync(`folder-${id}`, "utf8")
            yield* answers.save({ _tag: "folder", path }, id)
            process.exit(16 + id)
          }
          return undefined
        }), { _tag: "repeat" }),
      },
    })
    const live = yield* handle.ready
    if (phase === "start") {
      if (schedule === "before") {
        for (const path of changes()) yield* live.dispatch({ _tag: "changed", path })
      }
      yield* live.dispatch({ _tag: "begin" })
    }
    yield* live.idle()
    assert.equal(phase, "resume")
    const { folders, counts } = live.getState()
    const matches = Object.entries(counts).filter(([path]) => folders.some(prefix => path.startsWith(prefix))).sort()
    const elapsed = performance.now() - start
    // The last 34 changes are outside the watched folders. Witness the same
    // state that produced the list, not a later state after writing the reply.
    if (process.argv[4] === "--catch-up") {
      const total = Object.values(counts).reduce((sum, n) => sum + n, 0)
      process.stdout.write(JSON.stringify({ delivery, recovered, folders, matches, elapsed, total }) + "\n")
      return
    }
    process.stdout.write(JSON.stringify({ delivery, recovered, folders, matches, elapsed }) + "\n")
  })))
}
