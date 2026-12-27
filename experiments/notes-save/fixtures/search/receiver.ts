// Stand-in for one attached reader. Number deliveries at receipt, not while
// copying them into the test log. Do not infer a quiet interval from a gap.
import { defineMachine } from "@kampus/tea";
import { foldEvents } from "@kampus/tea/testing/effect";
import { Schema } from "effect";
import { isDeepStrictEqual as same } from "node:util";

export type Mode = "observed" | "replay";
export function receiver<A>(output: Schema.Schema<A>, initial: A) {
  const Snapshot = Schema.Struct({ sequence: Schema.Int, rows: output });
  type Snapshot = typeof Snapshot.Type;
  const receive = (rows: A) => ({ _tag: "receive", rows }) as const;
  const reader = defineMachine({
    types: { model: {} as Snapshot, msg: {} as ReturnType<typeof receive> },
    init: (saved) => [saved ?? { sequence: 0, rows: initial }, []],
    update: { receive: (s, m) => [{ sequence: s.sequence + 1, rows: m.rows }, []] },
  });
  function readWindow(
    before: Snapshot,
    deliveries: readonly Snapshot[],
    after: Snapshot,
    mode: Mode,
  ) {
    if (
      before.sequence < 0 ||
      after.sequence !== before.sequence + deliveries.length ||
      deliveries.some((d, i) => d.sequence !== before.sequence + i + 1)
    )
      return "inconclusive";
    if (!same(deliveries.at(-1) ?? before, after)) return "inconclusive";
    const during = deliveries.map((d) => d.rows);
    if (mode === "observed") return during;
    const fold = foldEvents(reader, undefined, before, during.map(receive));
    if (!same(fold.finalState, after)) return "inconclusive";
    return fold.steps.map((step) => step.next.rows);
  }
  return { Snapshot, receive, reader, readWindow };
}
