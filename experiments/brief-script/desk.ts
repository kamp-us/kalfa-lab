import { readFileSync } from "node:fs"
import { Program } from "@kalfa/program"
import { Effect, Result, Schema } from "effect"
import { ProcessLedger } from "@kalfa/program/ledger"
import { version } from "./src/Pack.test-support.ts"
import * as brief from "./brief.fab.ts"

export const desk = readFileSync(new URL("desk.fab", import.meta.url), "utf8")
const declaration = Program.make("paper", {
  args: {},
  inputs: { go: Schema.Struct({}).annotate({ actions: [] }) },
  outputs: {},
  events: {},
  startup: { actions: [] },
  needs: [],
  provides: [brief.active],
})
const implementation = Program.implement(declaration, { inputs: { go: () => Effect.void } })
export const paper = {
  declaration,
  version: version(14),
  program: Program.supervise(Result.getOrThrow(Program.bind({ declaration, implementation })), {
    restart: ProcessLedger.restartAfter([]),
  }),
}
export const events = Schema.decodeUnknownSync(
  Schema.Struct({
    record: Schema.Struct({
      msg: Schema.Struct({
        value: Schema.Struct({
          events: Schema.Array(
            Schema.Struct({ event: Schema.Json, metadata: Schema.Struct({ origin: Schema.Json }) }),
          ),
        }),
      }),
    }),
  }),
)
export const send = Schema.decodeUnknownSync(
  Schema.Struct({
    job: Schema.Struct({ id: Schema.String }),
    to: Schema.Struct({ id: Schema.String }),
    operation: Schema.String,
    version: Schema.String,
    input: Schema.Json,
  }),
)
