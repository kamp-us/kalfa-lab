import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { bind, nativeCaller } from '../../host.ts'
import { run } from '../fom.ts'
import { compileHandler } from '../compile.ts'
import { read } from '@kalfa/fabsh'
import { connect, eligible } from '../listeners/listeners.mjs'

// A shared prompt line describes one connection, not a general script.
// Compare compiled field references, not formatting or the order of keys.
function route(text, catalog, remove = false) {
  // The exact source we persist is the only authority, both now and on replay.
  const {nodes:[node,extra], faults} = read(text, 'prompt')
  if (faults[0]) throw Error(faults[0].explanation)
  const handler = remove && node?._tag === 'disconnectHandler' ? node.handler : node
  if (extra || handler?._tag !== 'handler') throw Error('Expected one event connection.')
  const definition = compileHandler(handler,catalog)
  const {steps,handlers} = definition.chain
  if (handlers.length || steps.filter(s => s.kind === 'call').length !== 1) {
    throw Error('A prompt connection needs one operation. Use a file for a longer handler.')
  }
  const [source,event] = definition.when
  const {binding,operation} = steps.at(-1).operation
  const slots = new Map()
  let fields = Object.keys(catalog[source].events[event].fields).map(key => [key,key])
  slots.set(definition.input.id,new Map(fields))
  for (const step of steps.slice(0,-1)) {
    fields = Object.entries(step.fields).map(([key,field]) => {
      if ('binding' in field) throw Error('Use a file to read other outputs in a handler.')
      return [key,slots.get(field.source).get(field.field)]
    })
    slots.set(step.output.id,new Map(fields))
  }
  const map = {text:JSON.stringify(fields.sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0))}
  return {definition,source,event,binding,operation,map}
}

export function connections(dir,mounts,author = 'local user') {
  const file = join(dir,'connections.json')
  let rows = existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : []
  const catalog = Object.fromEntries([...mounts].map(([alias,mount]) => [alias,mount.program]))
  const save = next => {
    writeFileSync(file+'.next',JSON.stringify(next),{mode:0o600})
    renameSync(file+'.next',file)
    rows = next
  }
  function update(id,fields) {
    save(rows.map(row => row.id === id ? {...row,...fields} : row))
  }
  function original(id) {
    const found = [...mounts.values()].filter(m => m.host.identity.notebook === id)
    if (found.length !== 1) throw Error('Original subscription instance unavailable')
    return found[0]
  }
  async function change(text, remove) {
    const {source,event,binding,operation,map} = route(text,catalog,remove)
    const {notebook,events} = await Effect.runPromise(mounts.get(source).log)
    const recipient = mounts.get(binding).host.identity.notebook
    if (notebook === recipient) throw Error('This room cannot connect an instance to itself.')
    const result = connect(rows,{
      flow:'prompt',author,source:notebook,event,recipient,operation,map,text,
      names:{source,recipient:binding},
      last:events.at(-1)?.id ?? null,
    },events.length)
    if (result.kind === 'conflict') throw Error('That connection already uses a different mapping. The original is unchanged.')
    const existing = result.listener
    if (remove) {
      if (result.kind !== 'present') throw Error('No such connection.')
      if (existing.pending) throw Error('A notification is still unconfirmed. The connection is unchanged.')
      save(rows.filter(row => row.id !== existing.id))
      return {kind:'disconnected',id:existing.id}
    }
    if (result.kind === 'connected') save(result.rows)
    return result.kind === 'present'
      ? {kind:'present',id:existing.id,author:existing.author}
      : {kind:'connected',id:existing.id}
  }

  async function deliver(row) {
    const source = original(row.source), target = original(row.recipient)
    const {events} = await Effect.runPromise(source.log)
    if (row.since > 0 && events[row.since-1]?.id !== row.last) throw Error('Missing history at the saved subscription position')
    const {definition,binding} = route(row.text,{
      [row.names.source]:source.program,[row.names.recipient]:target.program,
    })
    const invoke = nativeCaller(bind(row.recipient,target.program,target.host),{observe(){}})
    const available = events.map(({id,source:[,name],data},index) => ({id,source:row.source,name,data,position:index+1}))
    const next = eligible(row,available)
    if (row.pending && row.pendingEvent !== next[0]?.id) throw Error('Missing history for an unfinished notification')
    for (const item of next) {
      const event = {id:JSON.stringify([row.id,item.id]),source:definition.when,data:item.data}
      const result = await run(definition,event,{
        identify:alias => alias === binding ? row.recipient : undefined,
        load:() => row.pending,
        save:(_,pending) => update(row.id,{pending,pendingEvent:item.id}),
        mapped() {}, send:request => invoke('send',request), lookup:request => invoke('lookup',request),
      })
      if (result !== 'done') throw Error('Notification unconfirmed. No retry sent.')
      update(row.id,{since:item.position,last:item.id,pending:undefined,pendingEvent:undefined})
      row = rows.find(next => next.id === row.id)
    }
  }
  async function catchUp() {
    // The caller's answer and each subscription's progress are independent.
    for (const row of rows) {
      try { await deliver(row) }
      catch (cause) { console.error(`Subscription ${row.id}: ${cause.message}`) }
    }
  }
  return {add:text => change(text,false),remove:text => change(text,true),catchUp}
}
