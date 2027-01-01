import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { initialize, run, session } from './subject.mjs'

if (process.argv[2] === 'child') {
  const { dir, forward, steps } = JSON.parse(readFileSync(0, 'utf8'))
  await session(dir, forward, steps, snapshot => console.log(JSON.stringify(snapshot)))
} else {
  const path = 'night-drive.wav'
  const notes = [{ id:7, text:`${path}: kick` }, { id:8, text:'sunrise.wav: strings' }]
  const scan = { op:'export', path, change:'mix-1', notes }
  const restart = { op:'restart' }, inspect = { op:'inspect' }
  const steps = [scan, restart, inspect, inspect]
  const fresh = await run({forward:true, steps})
  function independent(snapshots) {
    const rest = structuredClone(snapshots.slice(1))
    snapshots[0].received[0].data.ids.push(42)
    snapshots[0].inputs[0].notes[0].text = 'edited'
    assert.deepEqual(snapshots.slice(1), rest)
  }
  independent(fresh)
  for (const field of ['received','inputs']) {
    const shared = await run({forward:true, steps})
    shared[1][field] = shared[0][field]
    assert.throws(() => independent(shared), {code:'ERR_ASSERTION'})
  }
  for (const forward of [false,true]) {
    const dir = mkdtempSync(join(process.cwd(), '.reopen-'))
    try {
      initialize(dir)
      function start(batch) {
        const {status,stderr,stdout} = spawnSync(process.execPath, [process.argv[1],'child'], {
          input: JSON.stringify({dir, forward, steps:batch}), encoding:'utf8', timeout:30000,
        })
        assert.equal(status,0,stderr)
        return stdout.trim().split('\n').map(line => JSON.parse(line))
      }
      const [first] = start([scan])
      const published = [{ name:'reported', data:{path,change:'mix-1',ids:[7]} }]
      assert.deepEqual(first.received, forward ? published : [])
      assert.deepEqual(first.emitted, published)
      assert.equal(first.sends,1)
      assert.equal(first.reads,1)
      for (let i=0; i<2; i++) {
        assert.deepEqual(start([restart, inspect, inspect]), [first,first,first])
      }
      const [next] = start([{...scan, change:'mix-2', notes:[notes[1]]}])
      assert.deepEqual(next.received, forward ? [...published,
        { name:'reported', data:{path,change:'mix-2',ids:[]} }] : [])
      assert.equal(next.sends,2)
      assert.equal(next.reads,2)
      assert.deepEqual(start([restart, inspect, inspect]), [next,next,next])
    } finally { rmSync(dir,{recursive:true,force:true}) }
  }
  console.log('Separate snapshots and clean process reopens passed; no crash-window claim.')
}
