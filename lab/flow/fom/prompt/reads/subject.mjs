import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { withRoom } from '../subject.mjs'

// Inspect the room without opening any journals. Include file identity and
// modification time so even replacing progress with the same JSON counts.
function snapshot(dir) {
  const files = new Map()
  for (const name of readdirSync(dir, {recursive:true})) {
    if (name === 'trace') continue
    const path = join(dir, name)
    const stat = statSync(path, {bigint:true})
    if (stat.isFile()) files.set(name, {ino:stat.ino, mtimeNs:stat.mtimeNs, bytes:readFileSync(path)})
  }
  const trace = join(dir, 'trace')
  return {files, trace:existsSync(trace) ? readFileSync(trace, 'utf8') : ''}
}

async function inspect(dir, step, request) {
  const before = snapshot(dir)
  const reply = await request()
  const after = snapshot(dir)
  assert.deepEqual(after.files, before.files, `room files changed on ${step}`)
  assert.ok(after.trace.startsWith(before.trace), `trace rewritten on ${step}`)
  for (const line of after.trace.slice(before.trace.length).split('\n').filter(Boolean)) {
    assert.equal(JSON.parse(line).kind, 'output', `operation on ${step}`)
  }
  return reply
}

// Check the status as well as the reply, without guessing from the alias
// which references will be visible in the current room.
export async function history(dir, ref) {
  const args = [join(import.meta.dirname, '../client.mjs'), dir, '--history', ref]
  const result = await promisify(execFile)(process.execPath, args, {timeout:15000}).catch(error => error)
  assert.match(result.stdout, /^[^\r\n]+\n$/)
  const reply = JSON.parse(result.stdout)
  assert.equal(result.code ?? 0,reply.kind === 'error' ? 1 : 0)
  return reply
}

export async function run(steps) {
  assert.ok(steps.filter(step => step === 'restart').length <= 2)
  return withRoom(async ({dir, launch, restart}) => {
    const replies = []
    let prompt
    async function once(mode, arg) {
      const client = launch('client.mjs', mode, arg)
      const reply = JSON.parse(await client.line())
      await client.close()
      return reply
    }
    for (const step of steps) {
      if (step === 'restart') {
        await prompt?.close()
        prompt = undefined
        await restart()
        replies.push(null)
      } else if (step === 'scan') {
        replies.push(await once('--scan', './exports/mix.wav'))
      } else if (step.includes('#')) {
        replies.push(await inspect(dir, step, () => history(dir, step)))
      } else {
        if (!prompt) {
          prompt = launch('client.mjs')
          await prompt.connect()
        }
        const line = step === 'start' ? 'remind with { book: @mine } as today' : step
        const send = () => prompt.send(line)
        replies.push(step.includes('.') ? await inspect(dir, step, send) : await send())
      }
    }
    await prompt?.close()
    return replies
  })
}
