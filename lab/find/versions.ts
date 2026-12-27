import type { Version } from "./observe.ts"

const original: Version = { deliver: (_, active) => [active] }
export const versions = {
  original,
  repeat: { deliver: (_, active) => [active, active] },
  flash: { deliver: (stage, active, reply) => stage === "held" && reply ? [reply, active] : [active] },
  early: { deliver: (stage, active, reply) => stage === "held" && reply ? [reply] : [active] },
  stale: { deliver: (stage, active, reply) => stage === "released" && reply
    ? [[{ id: 7, text: "cart" }, { id: 8, text: "login" }], active] : [active] },
  wrongReply: { ...original, answer: () => [] },
  frozen: { deliver: () => [] },
  // An editor bug, not a Search bug. Both runs go blank during Archive.
  editorFlash: { deliver: (stage, active) => stage === "archived" ? [[], active] : [active] },
} satisfies Record<string, Version>
