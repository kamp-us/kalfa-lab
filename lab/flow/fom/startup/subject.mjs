import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { log } from '../composition/programs.mjs'

const worker = fileURLToPath(new URL('./worker.mjs', import.meta.url))

function birth(rows) {
  assert.equal(rows[0]?._tag, 'birth')
  const {notebook, args} = rows[0].state
  return {notebook, args}
}

async function snapshot(dir, accepted) {
  const pr = await log(dir, 'instances/pr', {name:'Feedback'})
  const repair = await log(dir, 'children/repair/instances/tool', {name:'Patcher'})
  const verifier = await log(dir, 'instances/verifier', {name:'Checks'})
  const children = {pr:birth(pr), repair:birth(repair), verifier:birth(verifier)}
  const applied = new Set(repair.filter(row => row._tag === 'applied').map(row => row.sourceId))
  const reviews = repair.filter(row => row._tag === 'message' && row.msg._tag === 'step_ok' && applied.has(row.id))
    .map(({msg}) => {
      assert.equal(msg.cmd.operation, 'propose')
      return msg.cmd.input
    })
  return {accepted, children, reviews}
}

export async function run(steps) {
  const root = mkdtempSync(join(tmpdir(), 'startup-'))
  try {
    const frames = []
    for (const {room, args, comment} of steps) {
      assert.ok(room === 'a' || room === 'b')
      const dir = join(root, room)
      mkdirSync(dir, {recursive:true})
      const child = spawnSync(process.execPath, [worker, dir, JSON.stringify({args, comment})], {
        stdio:['ignore', 'inherit', 'inherit', 'pipe'], encoding:'utf8',
      })
      if (child.error) throw child.error
      if (child.status !== 0) throw Error(`Startup worker stopped: ${child.signal ?? child.status}`)
      frames.push(await snapshot(dir, JSON.parse(child.output[3])))
    }
    return frames
  } finally { rmSync(root, {recursive:true, force:true}) }
}
