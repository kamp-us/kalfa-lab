// Fault injection at the log and transport boundary. The server and crash
// checks exercise the actual Programs. Here we can replace a pending event.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Effect } from 'effect'
import { Notes } from '../../../../../examples/notes/whole/Notes.ts'
import { Inbox } from '../../listeners/inbox.mjs'
import { connections } from '../connections.mjs'

const dir = mkdtempSync(join(tmpdir(),'listener-gap-'))
const events = [], calls = [], warnings = []
let available = false
const source = {
  program:Notes,host:{identity:{notebook:'A'}},log:Effect.sync(() => ({notebook:'A',events})),
}
const append = id => events.push({id,source:['mine','saved'],data:{id:events.length+7,text:id}})
function attempt(method,request) {
  return {operations:{notify(note) {
    calls.push({method,request,note})
    return available ? Effect.succeed(note.id) : Effect.fail({_tag:'OutcomeUnknown'})
  }}}
}
const target = {program:Inbox,host:{identity:{notebook:'B'},
  client:id => attempt('send',id),recover:r => attempt('lookup',r.id),
}}
const mounts = new Map([['mine',source],['inbox',target]])
const room = () => connections(dir,mounts)
const warn = console.error
try {
  console.error = message => warnings.push(message)
  append('before')
  const {id} = await room().add('on @mine#saved -> @inbox:notify')
  append('pending')
  await room().catchUp()
  assert.match(warnings.pop(),/unconfirmed/)
  await assert.rejects(room().remove('on @mine#saved -> @inbox:notify'),/unconfirmed/)
  const original = events.pop()
  append('substitute')
  available = true
  await room().catchUp()
  assert.match(warnings.pop(),/Missing history/)
  assert.equal(calls.length,1)
  events[1] = original
  append('next')
  mounts.delete('inbox')
  await room().catchUp()
  assert.match(warnings.pop(),/unavailable/)
  // Leaving the old name empty cannot catch an implementation that guesses
  // by name first and falls back to identity. Give it a working impostor.
  mounts.set('inbox',{program:Inbox,host:{identity:{notebook:'replacement'},
    client:id => attempt('wrong send',id),recover:r => attempt('wrong lookup',r.id),
  }})
  await room().catchUp()
  assert.deepEqual(calls.map(call => call.method),['send'],'must not contact the replacement')
  assert.match(warnings.pop(),/unavailable/)
  mounts.set('renamed',target)
  assert.deepEqual(await room().add('on @mine#saved -> @renamed:notify'),{kind:'present',id,author:'local user'})
  await room().catchUp()
  await room().catchUp()
  assert.deepEqual(warnings,[])
  assert.deepEqual(calls.map(({method,note}) => [method,note.text]),[['send','pending'],['lookup','pending'],['send','next']])
  assert.equal(calls[0].request,calls[1].request)
  assert.notEqual(calls[1].request,calls[2].request)
  console.log('Gap reported, no receipt borrowed. Original recipient resumed under a new name.')
} finally {
  console.error = warn
  rmSync(dir,{recursive:true,force:true})
}
