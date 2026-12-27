import { randomUUID } from "node:crypto"

// The actual candidate needs only the submitted request, not a catalogue.
export const byRequest = (id: string) => id

// Independent pair: new directories start at 1. Rebuilding from an array index starts at 0.
const numbered = {
  offByOne(id: string, known: readonly string[]) {
    const index = known.findIndex(name => name.endsWith(`_${id}`))
    return `${index < 0 ? known.length + 1 : index}_${id}`
  },
  reuseName(id: string, known: readonly string[]) {
    return known.find(name => name.endsWith(`_${id}`)) ?? `${known.length + 1}_${id}`
  },
}

export const routes = {
  byRequest,
  prefixed: (id: string) => `book-${id}`,
  latest: (id: string, known: readonly string[]) => known.includes(id) ? known.at(-1)! : id,
  perDelivery: () => randomUUID(),
  ...numbered,
}
