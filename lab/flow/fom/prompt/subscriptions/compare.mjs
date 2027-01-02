import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'
import { compareSuites } from '../comparison.mjs'

// Preserve equality across clients and restarts, separately for each kind of
// opaque identity. Note IDs and payloads are caller-visible, not opaque.
function labels() {
  const names = new Map()
  return id => {
    if (typeof id !== 'string' || !id) return id
    if (!names.has(id)) names.set(id, String(names.size))
    return names.get(id)
  }
}

function normalize(rows) {
  const connection = labels(), notebook = labels(), request = labels(), occurrence = labels()
  return rows.map(({reply, sends, inbox}) => ({
    reply: ['connected', 'present'].includes(reply?.kind) ? {...reply, id:connection(reply.id)} : reply,
    sends: sends.map(send => ({...send, notebook:notebook(send.notebook), request:request(send.request)})),
    inbox: inbox.map(event => ({...event, id:occurrence(event.id)})),
  }))
}

await compareSuites({builder, blind, run, variants, normalize, budget:{jobs:1, steps:18}})
