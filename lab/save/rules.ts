import { isDeepStrictEqual as same } from "node:util"
import type { Call, History } from "./cases.ts"

type Note = { readonly id: number; readonly text: string }
type Reply = Note | { readonly _tag: string; readonly id?: string }
export type Observation = {
  readonly call: Call
  readonly outcome: "Success" | "Failure"
  readonly reply: Reply
  readonly active: readonly Note[]
}

// This reference knows the notebook agreement, not Program, tea or the test versions.
export function expected(history: History): Observation[] {
  const requests = new Map<string, { text: string; reply: Reply }>()
  const notes: Note[] = []
  return history.map(call => {
    const [id, text] = call
    const prior = requests.get(id)
    let reply: Reply
    if (prior) {
      reply = prior.text === text ? prior.reply : { _tag: "RequestConflict", id }
    } else {
      reply = text.trim() ? { id: notes.length + 7, text } : { _tag: "InvalidNote" }
      if (!("_tag" in reply)) notes.push(reply)
      requests.set(id, { text, reply })
    }
    return { call, outcome: "_tag" in reply ? "Failure" : "Success", reply, active: [...notes] }
  })
}

const summary = ({ reply }: Observation) => "_tag" in reply ? reply._tag : reply.id
export const checks = {
  idOrTag: (want: Observation, got: Observation) => summary(want) === summary(got),
  reply: (want: Observation, got: Observation) => want.outcome === got.outcome && same(want.reply, got.reply),
  reader: (want: Observation, got: Observation) => same(want.active, got.active),
}
