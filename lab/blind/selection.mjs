// Exercise the newer source adapter with an in-memory peer, not the installed one.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const check = (file, sha) => assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), sha)
const launcher = resolve(process.argv[2])
check(launcher, 'bf325901835938c9fcc11762ddf3a2141d0f81d755fcedb5ff77e8ec5e1ddaa9')
const { stage } = await import(pathToFileURL(launcher))
const { dir, work, run: [command, ...args] } = stage()
try {
  const max = join(dir, 'max')
  const profile = args.indexOf('-f')
  assert(args.includes('/usr/bin/sandbox-exec') && profile > 0)
  check(args[profile + 1], '6b8f4a6a27bfe6a36b6de1193e4a977d9c87f70e498d9429314791bdbf0be43e')
  check(join(max, 'peer.mjs'), '98f8b4fcddaa40be9bfb2d363bb28f41618f9be45542c2833871709661ceaa90')
  check(join(max, 'catalog.ts'), '0f2c4315849331bf62ee37fee77d6e7ceada1bb1d9bd7154c43112fa9d73c7ed')
  check(join(max, 'opus-max.mjs'), 'fc1011f6a928f5d2aee33a48bd4e6897021163156f9bec3b93447f1519b5dbbc')
  const entry = join(max, 'probe.mjs')
  writeFileSync(entry, `
    import assert from 'node:assert/strict'
    import { dispatch, offers } from './opus-max.mjs'
    import { received } from './registrations.mjs'
    assert.equal(process.env.PI_OFFLINE, '1')
    const model = { harness: 'scripted', profile: 'practice', model: 'claude-opus-5-6' }
    const rows = await offers(process.argv[2])
    assert.equal(rows.length, 1)
    assert.equal(rows[0].state, 'offered')
    assert.deepEqual(rows[0].choices, [{ ...model, model: process.argv[3] === 'alias' ? 'opus' : model.model }])
    let taken = 0
    const send = () => dispatch({ id: crypto.randomUUID(), folder: process.argv[2], model, effort: 'medium' },
      () => { taken++; return 'Sample only.' })
    if (process.argv[3] === 'alias') {
      await assert.rejects(send(), /no matching offer|Unavailable/)
      assert.equal(taken, 0)
      assert.deepEqual(received, [])
      console.log('Alias only: 0 prompts taken, 0 received.')
    } else {
      const result = await send()
      assert.equal(taken, 1)
      assert.equal(result.end, 'end_turn')
      assert.equal(result.tools, 0)
      assert.equal(result.model, model.model)
      assert.equal(received.length, 1)
      assert.equal(received[0].model, model.model)
      assert.equal(received[0].text, 'Sample only.')
      assert.equal(result.effort, undefined)
      console.log('Exact model, no effort offered: 1 prompt taken, 1 received. Not suitable for the pilot.')
    }
  `, { flag: 'wx' })
  writeFileSync(join(max, 'registrations.mjs'), `
    import { peer } from './peer.mjs'
    const models = process.argv[3] === 'alias' ? ['opus'] : ['claude-opus-5-6']
    export const received = []
    export const registrations = { scripted: peer('scripted', { profile: 'practice', models }, {
      record: e => { if (e.event === 'prompt') received.push(e) }, answer: () => 'Sample answer.',
    }) }
  `)
  for (const offer of ['alias', 'exact']) {
    execFileSync(command, [...args, entry, join(dir, 'empty'), offer], { cwd: work, timeout: 15000, stdio: 'inherit' })
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
