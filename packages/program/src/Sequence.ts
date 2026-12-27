import { Effect, Schema } from "effect"
import * as State from "./State.js"

export const make = (first: number) => Effect.gen(function* () {
  const counter = yield* State.make(Schema.Int, first)
  const next = Effect.gen(function* () {
    const id = yield* counter.get
    yield* counter.set(id + 1)
    return id
  })
  return { next }
})
