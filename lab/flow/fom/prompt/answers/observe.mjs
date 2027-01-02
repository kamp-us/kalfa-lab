// Test-only preload. Wrap the actual packed Program, not the caller's
// description of what it meant to do. Production has no disconnect switch.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Effect } from 'effect'

const programs = new URL('../../composition/programs.mjs',import.meta.url).href
registerHooks({load(url,context,next) {
  const result = next(url,context)
  if (url !== programs) return result
  const source = String(result.source)
  const start = 'const host = yield* open(Notes, NotesLive, store)'
  const target = 'return {identity, recover:host.recover, client(request) {'
  for (const part of [start,target]) assert.equal(source.split(part).length,2)
  return {...result,source:source.replace(start,'const raw = yield* open(Notes, NotesLive, globalThis.fault(dir,store))')
    .replace(target,`const host = globalThis.observeNotes(dir,identity,raw)\n  ${target}`)}
}})

// As in packages/program/test/failures.ts: refuse the input write once,
// not the lookup. A resend after the cut would now be able to commit.
globalThis.fault = (dir,store) => ({...store, async appendFenced(stream,rows,expected) {
  const cut = join(dir,'reject-input')
  if (existsSync(cut)) {
    const call = rows.map(row => JSON.parse(row).record.msg).find(msg => msg?._tag === 'call')
    if (call) {
      renameSync(cut,join(dir,'rejected'))
      writeFileSync(join(dir,'rejected'),call.id)
      return {_tag:'journal_io',operation:'append',uncertain:false,message:'before input'}
    }
  }
  return store.appendFenced(stream,rows,expected)
}})

globalThis.observeNotes = (dir,identity,host) => {
  function wrap(method,request,api,pending) {
    return {...api,operations:{...api.operations,save:input => Effect.gen(function* () {
      const rows = JSON.parse(readFileSync(join(dir,'calls.json'),'utf8'))
      const [row] = rows.filter(row => row.request === request)
      // Count even a stray send with a fresh, unrecorded ID before rejecting it.
      const call = {method,book:row?.actor,notebook:identity.notebook,request,text:input.text}
      appendFileSync(join(dir,'api.log'),JSON.stringify(call)+'\n')
      assert.ok(row,'the original submission must be stored before invoking Notes')
      assert.equal(row.notebook,identity.notebook)
      if (method === 'lookup') assert.equal(pending.notebook,row.notebook)
      assert.equal(row.operation,'save')
      assert.deepEqual(row.input,{text:input.text})
      const outcome = yield* Effect.exit(api.operations.save(input))
      const hold = join(dir,'hold')
      if (method === 'send' && existsSync(hold)) {
        writeFileSync(join(dir,'committed'),request)
        yield* Effect.promise(async () => {
          while (existsSync(hold)) await delay(10)
        })
      }
      return yield* outcome
    })}}
  }
  return {identity,client:id => wrap('send',id,host.client(id)),
    recover:pending => wrap('lookup',pending.id,host.recover(pending),pending)}
}
