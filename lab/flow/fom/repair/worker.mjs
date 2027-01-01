import assert from 'node:assert/strict'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { checkpoints } from '../../host.ts'
import { link } from '../engine.ts'
import { NeedsDecision } from '../overnight.ts'
import { readScript } from '../script.ts'
import { boundary, frame, hold } from './observe.mjs'
import { repairRoom } from './room.mjs'

const [, , dir, mode, order, phase] = process.argv
const read = path => readFileSync(join(process.env.FABSH_LAB_ROOT, path), 'utf8')
const path = 'examples/overnight/overnight.fab'
let text = read(path)
if (mode === 'missing') {
  text = text.replace('$comment ->', '->').replace(/\n  on NeedsDecision \([\s\S]*?\n  \)/, '')
}
if (mode === 'wrong') text = text.replace('on NeedsDecision', 'on Other')
let child
if (mode !== 'native') {
  const path = 'examples/overnight/programs/repair.fab'
  child = {path, text: read(path)}
  if (mode === 'alias') child.text = child.text.replaceAll('tool', 'other')
  if (mode === 'typo') child.text = child.text.replace('@tool:propose', '@tool:missing')
}

const services = {
  prepare: Effect.fn(function* (comment) {
    frame.executed.push(structuredClone(comment))
    const swapped = mode === 'swapped'
    if (comment.id === (swapped ? '41' : '42')) {
      return yield* new NeedsDecision({reason: swapped ? 'Pick a target' : 'Missing context'})
    }
    return 'sample patch'
  }),
  inspect(proposal) {
    frame.verified.push(structuredClone(proposal))
    return Effect.succeed({verdict: 'verified', evidence: 'local check'})
  },
  received(flag) { frame.flags.push(structuredClone(flag)) },
  observe() {}, mapped() {},
}

// Only the scripted outer call lacks a native client. In both cases inspect
// the actual public reply, including the error object before serialization.
function observe(connection) {
  if (connection.alias !== 'repair') return connection
  const {alias, notebook} = connection
  return {...connection, async invoke(method, request) {
    const {id, input} = request
    if (child) frame.outer.push({method, id, notebook, alias, input: structuredClone(input)})
    const answer = await connection.invoke(method, request)
    const {kind} = answer
    if (kind === 'success') {
      frame.answers.push({id: input.id, kind, value: structuredClone(answer.value)})
    } else if (kind === 'failure') {
      const {error} = answer
      frame.answers.push({id: input.id, kind, tag: error._tag,
        instance: error instanceof NeedsDecision, reason: error.reason})
    }
    return answer
  }}
}

async function drive(job) {
  const io = {...checkpoints(dir), key: event => event.id, mapped: services.mapped}
  const sequence = [...order]
  if (phase === 'resume') sequence.reverse()
  for (const digit of sequence) {
    const id = '4' + digit
    const data = {id, url: 'local/' + id, revision: 'rev-' + id, body: 'Check this edit'}
    const submit = () => job.handle({id, source: ['pr', 'commented'], data}, io)
    if (phase === 'cut') await hold(submit)
    else {
      assert.equal(await submit(), 'done')
      if (phase !== 'inert') boundary()
    }
  }
  if (phase === 'inert' || phase === 'cut') boundary()
  if (phase === 'cut') process.kill(process.pid, 'SIGKILL')
}

async function main() {
  const invalid = ['missing', 'wrong', 'typo'].includes(mode)
  let entries, plan
  try {
    const room = repairRoom(dir, services, child)
    entries = {...room, connect: start => Effect.map(room.connect(start), observe)}
    plan = link(readScript({path, text}), entries.declarations)
  } catch (error) {
    if (!invalid) throw error
    const message = error.diagnostic?.fields?.message ?? error.message
    writeFileSync(join(dir, 'error.json'), JSON.stringify(message))
    assert.deepEqual(readdirSync(dir), ['error.json'])
    return
  }
  assert.ok(!invalid, 'Invalid script linked')
  const declared = plan.catalog.repair.operations.propose.error === NeedsDecision
  writeFileSync(join(dir, 'declared.json'), JSON.stringify(declared))
  await Effect.runPromise(Effect.scoped(Effect.flatMap(plan.launch(entries.connect),
    job => Effect.promise(() => drive(job)))))
}

await main()
