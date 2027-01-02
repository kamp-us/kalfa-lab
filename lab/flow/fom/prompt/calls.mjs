import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Result, Schema } from 'effect'
import { literalArguments } from '../engine.ts'

const id = Schema.NonEmptyString
const identity = {notebook:id, request:id}
const requests = Schema.Array(Schema.Struct({...identity,actor:id,operation:id,input:Schema.Json}))
const saves = Schema.Array(Schema.Struct({...identity,book:id,text:Schema.String}))
const strict = {onExcessProperty:'error'}
const read = (file,schema) => Schema.decodeUnknownSync(schema,strict)(JSON.parse(readFileSync(file,'utf8')))
const encode = (schema,value) => Schema.encodeUnknownSync(Schema.toCodecJson(schema),strict)(value)
const unknown = reason => ({kind:'unknown',reason})
const hostFailures = new Set(['OutcomeUnknown','NotAccepted','RequestConflict','ReplyUnreadable'])
class InvalidFlag extends Error {}

function prior(dir, file) {
  if (existsSync(file)) return read(file,requests)
  // Read pre-upgrade Save receipts without rewriting the old file. The first
  // fresh submission includes them in the new ordered record, with original IDs.
  const old = join(dir,'saves.json')
  if (!existsSync(old)) return []
  return read(old,saves).map(({book,text,...ids}) => ({...ids,actor:book,operation:'save',input:{text}}))
}

// A mount supplies a Program, its running host and optional display conventions.
// Decoding, invocation and storage don't need to know its operation names.
export function calls(dir, mounts) {
  const file = join(dir,'calls.json')
  let rows = prior(dir,file)

  async function answer(mount, row, method) {
    const {host,program,present} = mount
    const {operation,request,notebook,actor} = row
    if (!Object.hasOwn(program.operations, operation)) return unknown('Original operation unavailable')
    const spec = program.operations[operation]
    const decoded = Schema.decodeUnknownResult(Schema.toCodecJson(spec.input),strict)(row.input)
    if (Result.isFailure(decoded)) return unknown('Original input unreadable')
    const api = method === 'send' ? host.client(request) : host.recover({_tag:'OutcomeUnknown', notebook, id:request})
    const result = await Effect.runPromise(Effect.result(api.operations[operation](decoded.success)))
    if (Result.isSuccess(result)) {
      const value = encode(spec.success,result.success)
      return present?.success?.(actor,operation,value) ?? {kind:'success',value}
    }
    // Host failures are plain records. A permissive error schema (even Json)
    // must not turn a missing receipt into a confirmed Program refusal.
    const failure = result.failure
    if (!(failure instanceof Error) && failure?.id === request && hostFailures.has(failure._tag)) {
      return unknown(failure._tag)
    }
    const error = encode(spec.error,failure)
    return present?.failure?.(actor,operation,error) ?? {kind:'failure',error}
  }

  function submit({actor:target,input:verb,args}) {
    const actor = target.text, operation = verb.text, mount = mounts.get(actor)
    const error = (message,offset) => ({kind:'error',message,column:offset+1})
    if (!mount) return error(`Unknown instance @${actor}`,target.range.start)
    const {program,host} = mount
    const name = `@${actor}:${operation}`
    if (!Object.hasOwn(program.operations,operation)) {
      return error(`Unknown operation ${name}. Available: ${Object.keys(program.operations).join(', ')}`,verb.range.start)
    }
    const schema = program.operations[operation].input
    if (!schema.fields) return error(`${name} does not accept named fields.`,verb.range.start)
    function reject(message,offset) { throw Object.assign(new InvalidFlag(message),{offset}) }
    let input
    try {
      const values = literalArguments(schema,args,name,
        (_,key,offset,hint) => reject(`Invalid argument --${key} for ${name}. ${hint}`,offset),
        key => reject(`Missing argument --${key} for ${name}.`,verb.range.start))
      input = encode(schema,values)
    } catch (cause) {
      if (cause instanceof InvalidFlag) return error(cause.message,cause.offset)
      throw cause
    }
    const row = {actor,notebook:host.identity.notebook,request:randomUUID(),operation,input}
    const next = [...rows,row]
    writeFileSync(file+'.next',JSON.stringify(next),{mode:0o600})
    renameSync(file+'.next',file)
    rows = next
    return answer(mount,row,'send')
  }

  async function check(all) {
    const results = []
    for (const row of rows) {
      const {actor,operation,input,request,notebook} = row
      if (!all && operation !== 'save') continue
      const matches = [...mounts.values()].filter(m => m.host.identity.notebook === notebook)
      const reply = matches.length === 1 ? await answer(matches[0],row,'lookup') : unknown('Original notebook unavailable')
      results.push(all ? {actor,operation,request,input,reply} : {book:actor,text:input.text,request,reply})
    }
    return results
  }
  return {submit,check}
}
