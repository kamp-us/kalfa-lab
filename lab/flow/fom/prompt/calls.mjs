import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Result, Schema } from 'effect'
import { hostFailure } from '../../host.ts'
import { literalArguments } from '../engine.ts'

const id = Schema.NonEmptyString
const identity = {notebook:id, request:id}
const requests = Schema.Array(Schema.Struct({...identity,actor:id,operation:id,input:Schema.Json,question:Schema.optionalKey(id)}))
const saves = Schema.Array(Schema.Struct({...identity,book:id,text:Schema.String}))
const strict = {onExcessProperty:'error'}
const read = (file,schema) => Schema.decodeUnknownSync(schema,strict)(JSON.parse(readFileSync(file,'utf8')))
const encode = (schema,value) => Schema.encodeUnknownSync(Schema.toCodecJson(schema),strict)(value)
const unknown = reason => ({kind:'unknown',reason})
class InvalidFlag extends Error {}

function prior(dir, file) {
  if (existsSync(file)) return read(file,requests)
  // Read pre-upgrade Save receipts without rewriting the old file. The first
  // fresh submission includes them in the new ordered record, with original IDs.
  const old = join(dir,'saves.json')
  if (!existsSync(old)) return []
  return read(old,saves).map(({book,text,...ids}) => ({...ids,actor:book,operation:'save',input:{text}}))
}

// A forwarded request is recorded against the real recipient's notebook,
// never the public alias. Only the exposed operation is available here.
const notebookOf = mount => mount.host ? mount.host.identity.notebook : mount.notebook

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
    if (mount.invoke) {
      const result = await mount.invoke(method,{id:request,notebook,target:[actor,operation],input:decoded.success})
      if (result.kind === 'success') return {kind:'success',value:encode(spec.success,result.value)}
      if (result.kind === 'failure') return {kind:'failure',error:encode(spec.error,result.error)}
      return unknown(result.kind)
    }
    const api = method === 'send' ? host.client(request) : host.recover({_tag:'OutcomeUnknown', notebook, id:request})
    const result = await Effect.runPromise(Effect.result(api.operations[operation](decoded.success)))
    if (Result.isSuccess(result)) {
      const value = encode(spec.success,result.success)
      return present?.success?.(actor,operation,value) ?? {kind:'success',value}
    }
    // Host failures are plain records. A permissive error schema (even Json)
    // must not turn a missing receipt into a confirmed Program refusal.
    const failure = result.failure
    if (hostFailure(failure,request)) {
      return unknown(failure._tag)
    }
    const error = encode(spec.error,failure)
    return present?.failure?.(actor,operation,error) ?? {kind:'failure',error}
  }

  function submit({actor:target,input:verb,args}, question) {
    const actor = target.text, operation = verb.text, mount = mounts.get(actor)
    const error = (message,offset) => ({kind:'error',message,column:offset+1})
    if (!mount) return error(`Unknown instance @${actor}`,target.range.start)
    const {program} = mount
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
    // Don't disclose the name of a private event through a forwarded call.
    if (mount.ended?.()) return error(`${name} was not sent. Its recipient ended. Restarting the room does not start a new instance.`,verb.range.start)
    if (mount.questions) {
      if (!question) return error('Reply to an open question. Use /questions first.',target.range.start)
      if (question.actor !== actor || question.operation !== operation || response(question.id) ||
          !mount.questions.matches(question.data,input)) return error('This answer does not match the open question.',verb.range.start)
    } else if (question) return error('That operation cannot answer this question.',verb.range.start)
    const row = {actor,notebook:notebookOf(mount),request:randomUUID(),operation,input,
      ...(question && {question:question.id})}
    persist([...rows,row])
    return answer(mount,row,'send')
  }

  async function check(all) {
    const results = []
    for (const row of rows) {
      const {actor,operation,input,request,notebook} = row
      if (!all && (operation !== 'save' || mounts.get(actor)?.invoke)) continue
      const matches = [...mounts.values()].filter(m => notebookOf(m) === notebook)
      const reply = matches.length === 1 ? await answer(matches[0],row,'lookup') : unknown('Original notebook unavailable')
      results.push(all ? {actor,operation,request,input,reply} : {book:actor,text:input.text,request,reply})
    }
    return results
  }
  function persist(next) {
    writeFileSync(file+'.next',JSON.stringify(next),{mode:0o600})
    renameSync(file+'.next',file)
    rows = next
  }
  function requireJournal(reopening) {
    if (existsSync(file)) return
    if (reopening) throw Error('Missing question answer history. Restore the original calls.json.')
    persist(rows)
  }
  function response(id) { return rows.find(row => row.question === id) }
  function checkQuestions(seen) {
    for (const row of rows) if (row.question && !seen.delete(row.question)) {
      throw Error('Missing or repeated question for a recorded answer.')
    }
  }
  return {submit,check,requireJournal,response,checkQuestions}
}
