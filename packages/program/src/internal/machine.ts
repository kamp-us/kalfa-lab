import { Cmd, defineMachine, type Settled } from "@kampus/tea"
import { eventSourcedStore, type FencedJournal } from "@kampus/tea/persistence"
import { Schema } from "effect"
import { ToolAnswer } from "./tool.js"

const Cells = Schema.Record(Schema.String, Schema.Json)
const Init = Schema.TaggedStruct("init", {})
const Created = Schema.TaggedStruct("init_ok", { cells: Cells })
const request = { id: Schema.NonEmptyString, operation: Schema.String, input: Schema.Json }
const Call = Schema.TaggedStruct("call", request)
const Answer = Schema.Struct({ ...request, ok: Schema.Boolean, reply: Schema.Json })
const Model = Schema.Struct({
  notebook: Schema.NonEmptyString,
  // Older notebooks were all argument-free.
  args: Schema.optionalKey(Schema.Json),
  cells: Schema.NullOr(Cells), // null until the whole import has been applied
  answers: Schema.Record(Schema.String, Answer),
})
type Model = typeof Model.Type
type Call = typeof Call.Type
export const answerFor = (model: Model, id: string) =>
  Object.hasOwn(model.answers, id) ? model.answers[id] : undefined

const Event = Schema.TaggedStruct("event", { name: Schema.String, data: Schema.Json })
const Commit = Schema.Struct({ writes: Cells, events: Schema.Array(Event), reply: Schema.Json })
export type Commit = typeof Commit.Type
const work = { ...request, cells: Schema.NullOr(Cells) }
const Command = Schema.TaggedStruct("step", work)
export type Command = typeof Command.Type

// A command needs the current cells to run, not another durable copy of them.
// On wake tea folds admitted answers first. Nothing is owed for a settled call.
const step = Cmd.define("step", {
  input: Schema.toStandardSchemaV1(Schema.Struct(work)),
  ok: Schema.toStandardSchemaV1(Commit),
  err: ["declined"],
  settledCmd: cmd => ({ ...cmd, cells: null }),
  loggedCmd: {
    keep: cmd => ({ ...cmd, cells: null }),
    restore: (kept, state) => {
      if (!Schema.is(Model)(state)) throw new Error("Invalid notebook")
      return answerFor(state, kept.id) ? null : { ...kept, cells: state.cells }
    },
  },
})

function settle(model: Model, cmd: Command, ok: boolean, reply: Schema.Json, writes?: Commit["writes"]): Model {
  const { id, operation, input } = cmd
  if (answerFor(model, id)) return model
  return {
    ...model,
    cells: writes ? { ...model.cells, ...writes } : model.cells,
    answers: { ...model.answers, [id]: { id, operation, input, ok, reply } },
  }
}

const Declined = Schema.TaggedStruct("declined", { reply: Schema.Json })
export const machine = defineMachine({
  types: {
    model: {} as Model,
    msg: {} as Call | typeof Created.Type | typeof ToolAnswer.Type | Settled<typeof step>,
    cmd: {} as typeof Init.Type | ReturnType<typeof step>,
    ctx: { notebook: "", initialize: false, args: {} as Schema.Json },
  },
  cmds: [step],
  init: (loaded, ctx) => loaded ? [loaded, []] : [
    { notebook: ctx.notebook, args: ctx.args, cells: ctx.initialize ? null : {}, answers: {} },
    ctx.initialize ? [Init.make({})] : [],
  ],
  update: {
    tool_answer: model => [model, []], // Only init_ok publishes the staged cells.
    init_ok: (model, { cells }) => [model.cells === null ? { ...model, cells } : model, []],
    call: (model, { id, operation, input }) => [model, answerFor(model, id) ? [] : [
      step({ id, operation, input, cells: model.cells }),
    ]],
    step_ok: (model, { cmd, value }) => [settle(model, cmd, true, value.reply, value.writes), []],
    step_err: (model, { cmd, error }) => {
      const { reply } = Schema.decodeUnknownSync(Declined)(error)
      return [settle(model, cmd, false, reply), []]
    },
  },
})

// tea's persistence API takes a synchronous safeParse validator.
function validator<S extends Schema.Top>(schema: S) {
  const valid = Schema.is(schema)
  return { safeParse: (data: unknown) => valid(data) ? { success: true, data } as const : { success: false } as const }
}
const result = { cmd: Command, at: Schema.Number }
const Message = Schema.Union([
  Created, ToolAnswer, Call,
  Schema.TaggedStruct("step_ok", { ...result, value: Commit }),
  Schema.TaggedStruct("step_err", { ...result, error: Declined }),
])
export const storeFor = (journal: FencedJournal, key: string) => eventSourcedStore(journal, {
  key, fenced: true, state: validator(Model), message: validator(Message), command: validator(Schema.Union([Init, Command])),
})
