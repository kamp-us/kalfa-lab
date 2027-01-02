import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'
import { open } from '@kalfa/program/lab'
import { Watch, Brief } from '../../composition/plan.mjs'
import { journal, Listener, liveListener, log, perform } from '../../composition/programs.mjs'
import { applied } from './observer.mjs'

function worker(dir, phase, cut = 'clean') {
  const child = spawnSync(process.execPath, ['worker.mjs', dir, phase, cut], {
    cwd:import.meta.dirname, encoding:'utf8', timeout:15000, killSignal:'SIGKILL',
  })
  if (child.error) throw child.error
  const stop = child.signal ?? child.status
  assert.equal(stop, cut === 'clean' ? 0 : 'SIGKILL', `${phase} (${cut}): ${child.stderr}`)
  return stop
}

function events(steps, name) {
  return steps.flatMap(step => step.value.events.map(event => {
    assert.equal(event.name, name)
    return event.data
  }))
}

async function frame(dir, cut) {
  const watch = applied(await log(dir, 'instances/files', Watch))
  const brief = applied(await log(dir, 'instances/report', Brief))
  const listener = applied(await log(dir, 'listener', Listener))
  const text = await readFile(join(dir, 'witness'), 'utf8')
  const records = text.trim().split('\n').map(line => JSON.parse(line))
  if (cut && cut !== 'clean') {
    const target = {watch, brief, listener}[cut]
    assert.equal(target.length, 1)
    assert.deepEqual(records.at(-1), {cut, request:target[0].cmd.id})
  }
  const sends = []
  for (const entry of records) {
    if ('cut' in entry) continue
    if ('generated' in entry) {
      assert.equal(sends.at(-1).request, undefined)
      sends.at(-1).request = entry.generated
    } else sends.push(entry)
  }
  // Read the public current output in a separate scope, only after the writer
  // has exited. A receive trace alone is not evidence of a committed delivery.
  const inbox = await perform(Effect.gen(function* () {
    const host = yield* open(Listener, liveListener(dir), journal(dir, 'listener'))
    return yield* host.client().outputs.entries
  }))
  assert.deepEqual(inbox, listener.map(step => step.cmd.input))
  return {scans:events(watch, 'scanned'), reviews:brief.map(step => step.cmd.input),
    reports:events(brief, 'reported'), inbox, sends}
}

export async function run(input) {
  assert.equal(input.length, 1)
  const [{cut}] = input
  assert.ok(['watch','brief','listener','clean'].includes(cut))
  const dir = await mkdtemp(join(tmpdir(), 'remind-replay-'))
  try {
    const stop = worker(dir, 'start', cut)
    const frames = [await frame(dir, cut)]
    for (const phase of ['reopen','reopen','next']) {
      worker(dir, phase)
      frames.push(await frame(dir))
    }
    return [{stop, frames}]
  } finally {
    await rm(dir, {recursive:true, force:true})
  }
}
