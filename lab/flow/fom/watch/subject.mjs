import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Watch } from '../composition/plan.mjs'
import { emissions, log } from '../composition/programs.mjs'
import { run as prompt } from '../prompt/subject.mjs'

async function snapshot(dir, {reviews, reports}) {
  // In this two-Program script the other instance beside report is Watch.
  // Discover its alias on disk rather than opening the requested name.
  const names = await readdir(join(dir, 'instances'))
  const watchers = names.filter(name => name !== 'report')
  assert.equal(watchers.length, 1)
  const [alias] = watchers
  const journal = await log(dir, join('instances', alias), Watch)
  assert.equal(journal[0]?._tag, 'birth')
  const {notebook, args} = journal[0].state
  const applied = new Set(journal.filter(row => row._tag === 'applied').map(row => row.sourceId))
  const inputs = journal.filter(row => row._tag === 'message' && row.msg._tag === 'step_ok' && applied.has(row.id))
    .map(({msg}) => {
      assert.equal(msg.cmd.operation, 'scan')
      return msg.cmd.input
    })
  const events = emissions(journal).map(event => {
    assert.equal(event.name, 'scanned')
    return event.data
  })
  return {alias, notebook, args, inputs, events, reviews, reports}
}

export async function run(steps) {
  const [start, ...rest] = steps
  assert.equal(start.op, 'start')
  const template = await readFile(new URL('../remind/remind.fab', import.meta.url), 'utf8')
  const source = template.replace('"./exports"', JSON.stringify(start.directory)).replaceAll('files', start.alias)
  const client = 'caller'
  const rows = []
  const replies = await prompt([
    {op:'edit', source}, {op:'open', client},
    {op:'line', client, text:'remind with { book: @mine } as today'},
    {op:'close', client}, ...rest,
  ], async (dir, step, row) => {
    if (step.op !== 'close') rows.push(await snapshot(dir, row))
  })
  assert.deepEqual(replies[2].reply, {kind:'started', alias:'today', book:'mine'})
  assert.equal(rows.length, steps.length)
  return rows
}
