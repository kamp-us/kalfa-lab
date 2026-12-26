import { isDeepStrictEqual as same } from "node:util"

export type Verdict =
  | { kind: "inconclusive"; reason: string }
  | { kind: "scored"; differences: { step: number; check: string; expected: unknown; actual: unknown }[] }

// The observer cannot choose the verdict. The rules cannot see which version ran.
export function compare<T extends { readonly call: unknown }>(
  expected: readonly T[], recording: unknown, valid: (row: unknown) => row is T,
  checks: Record<string, (want: T, got: T) => boolean>,
): Verdict {
  if (!expected.length || !Array.isArray(recording) || recording.length !== expected.length) {
    return { kind: "inconclusive", reason: "missing or extra observation" }
  }
  for (const [i, want] of expected.entries()) {
    const got: unknown = recording[i]
    if (!valid(got) || !same(want.call, got.call)) {
      return { kind: "inconclusive", reason: `invalid or misplaced observation ${i + 1}` }
    }
  }
  const differences = expected.flatMap((want, i) => Object.entries(checks).flatMap(([check, holds]) =>
    holds(want, recording[i]) ? [] : [{ step: i + 1, check, expected: want, actual: recording[i] }],
  ))
  return { kind: "scored", differences }
}
