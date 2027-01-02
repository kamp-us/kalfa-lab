import assert from 'node:assert/strict'
import { trace } from './trace.mjs'

trace(attempt => process.send({type:'attempt', ...attempt}))
process.on('message', command => {
  assert.equal(command, 'flush')
  process.send({type:'flushed'})
})
process.channel.unref()
