import { project } from '../history/facts.mjs'
import { reconstruct } from '../history/history.ts'
import { isDeepStrictEqual } from 'node:util'

// Read the receiving stores. Never ask the sender where it sent a request.
async function facts(journal, program) {
  const result = await journal.read(JSON.stringify([program, 'log']), 0)
  if (result._tag === 'read') return project(result.entries)
}

export async function identity(journal, program) {
  const id = (await facts(journal, program))?.notebook
  if (!id) throw new Error(`Missing ${program} identity`)
  return id
}

async function calls(journals, ids, program, select) {
  const entries = await Promise.all(Object.entries(journals).map(async ([slot, journal]) => {
    const history = reconstruct(ids[slot], await facts(journal, program))
    if (history.kind !== 'found') return [slot, null]
    return [slot, history.calls.flatMap(select)]
  }))
  return Object.fromEntries(entries)
}

function prepared({ operation, id, input, reply }) {
  if (operation === 'bind') return []
  const { notebook, ...rest } = reply
  if (operation !== 'prepare' || input.id !== id || !isDeepStrictEqual(input, rest)) {
    throw new Error('Cannot attribute preparation to its caller')
  }
  return [reply]
}

function received({ operation, id, input }) {
  if (operation !== 'save') throw new Error('Unexpected Notes operation')
  return [{ id, text: input.text }]
}

export async function observe(stores, flows, books) {
  return {
    prepared: await calls(stores.flows, flows, 'Flow', prepared),
    received: await calls(stores.books, books, 'Notes', received),
  }
}
