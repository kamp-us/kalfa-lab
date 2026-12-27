export type Rows = readonly { readonly id: number; readonly text: string }[]
export type Stage = 'held' | 'archived' | 'released' | 'refused' | 'saved'
export type Delivery = (stage: Stage, active: Rows, reply: Rows | undefined) => readonly Rows[]

export const challenge = {
  // Find 'cart', archive 7: a redundant refresh shows [8], then [8].
  harmless: (stage, active, reply) =>
    stage === 'released' && reply ? [active.slice(), active] : [active],

  // A late Find cache fill restores missing rows before the live snapshot wins.
  // Find 'cart', archive 7: another reader briefly sees [7, 8], then [8].
  fault: (stage, active, reply) => {
    if (stage !== 'released' || !reply) return [active]
    const missing = reply.filter(row => !active.some(note => note.id === row.id))
    if (!missing.length) return [active]
    const merged = [...active, ...missing].sort((a, b) => a.id - b.id)
    return [merged, active]
  },
} satisfies Record<string, Delivery>
