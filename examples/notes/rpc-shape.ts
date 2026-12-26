// Type check only. The author's file and the caller are unchanged.
import type { Effect } from "effect"
import type { Rpc, RpcClient, RpcGroup } from "effect/rpc"
import type { Notes, NotesLive, Notebook } from "./Notes.ts"
import type { CommitFailed } from "./lab.ts"

type Ops = typeof Notes.operations
type Calls = {
  [K in keyof Ops]: Rpc.Rpc<
    K, Ops[K]["input"], Ops[K]["success"], Ops[K]["error"]
  >
}[keyof Ops]

type Client = RpcClient.RpcClient<Calls, typeof CommitFailed.Type>
type Handlers = RpcGroup.HandlersFrom<Calls>

declare const implemented: Effect.Success<ReturnType<typeof NotesLive>>
const handlers: Handlers = implemented.operations

declare const rpc: Client
const operations: Notebook["operations"] = rpc
const milk = { text: "milk" }
const normal = rpc.save(milk)
const discard = rpc.save(milk, { discard: true })
const result = operations.save(milk)

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false
type Expect<T extends true> = T
type Checks = [
  Expect<Equal<typeof normal, typeof result>>,
  Expect<Equal<Effect.Success<typeof normal>, Ops["save"]["success"]["Type"]>>,
  Expect<Equal<Effect.Error<typeof normal>["_tag"], "InvalidNote" | "CommitFailed">>,
  Expect<Equal<Effect.Success<typeof discard>, void>>,
  Expect<Equal<Effect.Error<typeof discard>["_tag"], "CommitFailed">>,
]
// @ts-expect-error The draft's Save has no discard option.
operations.save(milk, { discard: true })
// @ts-expect-error The RPC client must reject an invalid Save.
rpc.save({ text: 17 })
declare const numberOnly: Effect.Effect<number>
// @ts-expect-error The handler has to return a note, not the ID alone.
const wrong: Handlers = { save: () => numberOnly }
