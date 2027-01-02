/** Compiler output for one event. Unlike AST.Handler, this identifies the
 * values each step can read and the calls each refusal can come from.
 * The runtime supplies actual values, request IDs and saved progress.
 */
import type { Schema } from 'effect'
import type { Location } from '@kalfa/diagnostics/Diagnostic'
import type { Endpoint } from '../flow.ts'

export type Definition = Body & { when: Endpoint }
export type Body = { input: Slot, chain: Chain }
export type Chain = {
  steps: readonly [...Step[], Call | Emit]
  handlers: readonly ErrorHandler[]
}
export type ErrorHandler = {
  source: { tag: string, sources: string[] }
  input: Slot
  chain: Chain
  location?: Location
}

export type Step = Mapping | Call | Emit
export type Slot = { id: string, alias?: string }
export type Reference = { source: string, field: string } | { binding: string, output: string }
export type Mapping = { kind: 'map', fields: Record<string, Reference>, output: Slot }
export type Call = {
  kind: 'call'
  id: string
  operation: { binding: string, operation: string }
  location?: Location
  // Only the legacy, unmapped failure call needs a local class on replay.
  directError?: Schema.Top
  // Only the final call of a scripted operation can return a refusal.
  forwardError?: Schema.Codec<unknown, unknown>
  success: Slot
}
export type Emit = {
  kind: 'emit'
  event: { name: string, final: boolean }
  schema: Schema.Struct<Readonly<Record<string, Schema.Codec<unknown, unknown>>>>
}
