import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { stream } from '../../../host.ts'
import { journal, perform } from '../../composition/programs.mjs'
import { Inbox } from '../../listeners/inbox.mjs'
import { withRoom } from '../subject.mjs'

async function snapshot(dir, reply) {
  const witness = join(dir, '..', 'sends')
  const sends = existsSync(witness) ? readFileSync(witness, 'utf8').trimEnd().split('\n').map(line => JSON.parse(line)) : []
  const {events} = await perform(stream(journal(dir, 'inbox'), 'inbox', Inbox.name))
  const inbox = events.map(({id, source, data}) => {
    assert.deepEqual(source, ['inbox', 'received'])
    return {id, data}
  })
  return {reply, sends, inbox}
}

export async function run(steps) {
  assert.ok(steps.filter(step => step.op === 'restart').length <= 2)
  return withRoom(async ({dir, launch, restart, limit}) => {
    const clients = new Map(), rows = []
    async function disconnect() {
      for (const client of clients.values()) await client.close()
      clients.clear()
    }
    for (const step of steps) {
      let reply = null
      if (step.op === 'restart') {
        await disconnect()
        await restart()
      } else {
        assert.ok(['a', 'b'].includes(step.client))
        if (!clients.has(step.client)) {
          const client = launch('client.mjs')
          await client.connect()
          clients.set(step.client, client)
        }
        reply = await clients.get(step.client).send(step.text)
      }
      rows.push(await limit(snapshot(dir, reply), 'Inbox'))
    }
    await disconnect()
    return rows
  }, new URL('./observe.mjs', import.meta.url).href)
}
