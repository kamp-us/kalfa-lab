import { Effect } from "effect"
import type { Notebook } from "../../examples/notes/Notes.ts"

export type Route = (id: string) => Notebook
export type Version = (real: Route) => Route

// Change only what is sent to the real host or returned to the caller.
function send(key: (id: string, text: string) => string, replace = false): Version {
  return real => id => ({
    outputs: real(id).outputs,
    operations: {
      save: input => real(key(id, input.text)).operations.save(
        replace && input.text === "milk" ? { text: "replacement" } : input,
      ),
    },
  })
}

export const controls = {
  original: real => real,
  switched: send(id => id, true),
  // Separate caches for invalid and valid calls lose conflicts across the boundary.
  splitCache: send((id, text) => text.trim() ? id : `blank:${id}`),
  // Reuse an ID for two new calls with equal text within a session.
  dedupText: real => {
    const first = new Map<string, string>()
    return send((id, text) => {
      if (!first.has(text)) first.set(text, id)
      return first.get(text)!
    })(real)
  },
  wrongReply: real => id => ({
    outputs: real(id).outputs,
    operations: { save: input => Effect.map(real(id).operations.save(input),
      note => ({ ...note, id: note.id + 1 })) },
  }),
} satisfies Record<string, Version>
