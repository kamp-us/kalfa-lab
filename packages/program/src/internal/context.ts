import { Context, type Schema } from "effect"

export type Cells = Readonly<Record<string, Schema.Json>>
export class Location extends Context.Service<Location, {
  readonly path: readonly string[]
  readonly used: Set<string>
}>()("@kalfa/program/Location") {}

export class Read extends Context.Service<Read, (key: string) => Schema.Json | undefined>()("@kalfa/program/Read") {}
export class Write extends Context.Service<Write, (key: string, value: Schema.Json) => void>()("@kalfa/program/Write") {}
export class Announce extends Context.Service<Announce, (name: string, value: unknown) => void>()("@kalfa/program/Announce") {}
