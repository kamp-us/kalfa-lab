import { Effect } from "effect"
import { using, type Reader } from "../brief/Brief.ts"
import { inspect, type Facts } from "./Deps.ts"

// Test-only caller. A single already typed reader slot, not a general resolver.
type Outputs = { readonly active: Reader, readonly visible: Reader }
export type Choice = { role: string, actor: string, output: keyof Outputs }

export function choose({ role, actor, output }: Choice, resolve: (name: string) => Outputs | undefined) {
  const outputs = resolve(actor)
  if (!outputs) return undefined
  const active = outputs[output]
  return {
    brief: using(active),
    deps: (allowed: Effect.Effect<boolean>) => inspect(Effect.map(allowed, (ok): Facts => ok
      ? { kind: "found", inputs: [{ role, from: { actor, output } }] }
      : { kind: "denied" })),
  }
}
