import { Effect } from "effect"
import { blind } from "./blind.ts"
import type { History } from "./cases.ts"
import type { Version } from "./controls.ts"

// The proposed control prefixes IDs. Keep the prefix internal, including on errors.
export const prefixed: Version = real => {
  const route = blind.equivalent(real)
  return id => ({
    outputs: route(id).outputs,
    operations: { save: input => Effect.mapError(route(id).operations.save(input),
      error => "id" in error ? { ...error, id } : error) },
  })
}

// After round 1. Two distinct requests, reopen, then retry the original.
// These are regression cases. They never count toward the discovery score.
function distinct(first: string, second: string, text: string): History {
  return [[first, "one"], [second, text], [first, "one"]]
}
export const witnesses = {
  foldCase: distinct("A", "a", "two"),
  numericKeys: distinct("007", "7", "one"),
  formDecoding: distinct("job+1", "job 1", "two"),
}
