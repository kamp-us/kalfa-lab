import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Notes } from '../../../../../examples/notes/whole/Notes.ts'
import { bookNames, emissions, log } from '../../composition/programs.mjs'
import { withRoom } from '../subject.mjs'

export async function run(steps) {
  assert.ok(steps.filter(step => step.op === 'restart').length <= 2)
  assert.ok(steps.filter(step => step.op === 'all').length <= 3)
  return withRoom(async ({dir, launch, restart, limit}) => {
    const api = join(dir, 'calls.log'), prior = new Map(), events = [], rows = []
    for (const step of steps) {
      let reply = null
      if (step.op === 'restart') await restart()
      else if (step.op === 'line') {
        const prompt = launch('client.mjs')
        await prompt.connect()
        reply = await prompt.send(step.text)
        await prompt.close()
      } else if (step.op === 'all') {
        const inspector = launch('client.mjs', '--answers', '--all')
        reply = JSON.parse(await inspector.line())
        await inspector.close()
      } else throw Error(`Unknown step ${step.op}`)

      const lines = existsSync(api) ? await readFile(api, 'utf8') : ''
      const calls = lines.split('\n').filter(Boolean).map(line => JSON.parse(line))
      const previous = rows.at(-1)?.calls ?? []
      assert.deepEqual(calls.slice(0, previous.length), previous)
      // A line targets one notebook. Interleave newly applied emissions by
      // step, not by concatenating the two notebooks' complete histories.
      for (const actor of bookNames) {
        const records = await limit(log(dir, actor, Notes), `Notes @${actor}`)
        const before = prior.get(actor) ?? []
        assert.deepEqual(records.slice(0, before.length), before)
        const added = emissions(records).slice(emissions(before).length)
        for (const {name, data} of added) events.push({actor, name, data})
        prior.set(actor, records)
      }
      rows.push({reply, calls, events:events.slice()})
    }
    return rows
  }, new URL('./observe.mjs', import.meta.url).href)
}
