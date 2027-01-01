import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync, watch } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(),'writer-'))
const args = ['serve.mjs',dir,'../remind/remind.fab']
const writer = join(dir,'.writer')
try {
  for (const phase of ['opening','ready','reopened']) {
    const watcher = watch(dir)
    const locked = new Promise(resolve => watcher.on('change',() => { if (existsSync(writer)) resolve() }))
    const host = spawn(process.execPath,args,{stdio:['ignore','pipe','inherit']})
    const exit = once(host,'exit')
    const ready = once(host.stdout,'data').then(([bytes]) => String(bytes).trim())
    const timeout = AbortSignal.timeout(15000)
    try {
      const state = await Promise.race([phase === 'opening' ? locked : ready, exit, once(timeout,'abort')])
      if (phase === 'opening') assert.equal(state,undefined)
      else assert.equal(state,'ready')
      assert.ok(existsSync(writer))
      if (phase === 'ready') {
        const other = spawnSync(process.execPath,args,{encoding:'utf8',timeout:10000})
        assert.equal(other.status,1)
        assert.match(other.stderr,/already locked/)
        assert.ok(existsSync(writer))
      }
      // A terminal signal and a forwarded one can arrive while the first
      // cleanup is running. Different signals can't be coalesced into one.
      host.kill('SIGTERM')
      host.kill('SIGINT')
      assert.deepEqual(await Promise.race([exit,once(timeout,'abort')]),[0,null])
      assert.ok(!existsSync(writer) && !existsSync(join(dir,'room.sock')))
    } finally {
      watcher.close()
      if (host.exitCode === null && !host.signalCode) host.kill('SIGKILL')
      await exit
    }
  }
  console.log('stopped at lock acquisition and after ready; refused another writer; same room reopened')
} finally { rmSync(dir,{recursive:true,force:true}) }
