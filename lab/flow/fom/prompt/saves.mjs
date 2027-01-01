import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Result, Schema } from 'effect'
import { InvalidNote } from '../../../../examples/notes/whole/Notes.ts'

// Save is the only direct operation tracked in this experiment. The room
// remembers what it asked, never a guessed outcome or a cached note number.
const submissions = Schema.Array(Schema.Struct({
  book:Schema.NonEmptyString, notebook:Schema.NonEmptyString,
  request:Schema.NonEmptyString, text:Schema.String,
}))

export function saves(dir, books) {
  const path = join(dir,'saves.json')
  let requests = existsSync(path)
    ? Schema.decodeUnknownSync(submissions)(JSON.parse(readFileSync(path,'utf8')))
    : []

  async function answer(api, {book,text}) {
    const result = await Effect.runPromise(Effect.result(api.operations.save({text})))
    if (Result.isSuccess(result)) return {kind:'saved',book,...result.success}
    if (result.failure instanceof InvalidNote) return {kind:'refused',error:'InvalidNote'}
    return {kind:'unknown',reason:result.failure._tag}
  }

  function submit(book,text) {
    const host = books.get(book)
    const row = {book,notebook:host.identity.notebook,request:randomUUID(),text}
    const next = [...requests,row]
    writeFileSync(path+'.next',JSON.stringify(next),{mode:0o600})
    renameSync(path+'.next',path)
    requests = next
    return answer(host.client(row.request),row)
  }

  function lookup(row) {
    // The label at submission time is for the reader, not an address for retry.
    const matches = [...books.values()].filter(host => host.identity.notebook === row.notebook)
    if (matches.length !== 1) return {kind:'unknown',reason:'Original notebook unavailable'}
    const api = matches[0].recover({_tag:'OutcomeUnknown', notebook:row.notebook, id:row.request})
    return answer(api,row)
  }

  async function check() {
    const rows = []
    for (const row of requests) {
      const reply = await lookup(row)
      rows.push({book:row.book,text:row.text,request:row.request,reply})
    }
    return rows
  }
  return {submit,check}
}
