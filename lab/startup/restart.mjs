// Deliberately open the same on-disk notebook in separate processes. No test
// adapter supplies setup arguments, and no in-memory map survives a restart.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileJournal } from '@kampus/tea/node'
import { Effect, Schema as S } from 'effect'
import { Program } from '@kalfa/program'
import { open } from '@kalfa/program/lab'

const [, , dir, phase] = process.argv
const launch = {repository:'studio/ink', revision:7}
const review = Program.make('Review', {
  args: {repository:S.NonEmptyString, revision:S.NumberFromString},
  operations: {check:{input:S.String, success:S.String, error:S.Never}}, events:{}, outputs:{},
})
const live = review.implement(({args}) => {
  appendFileSync(join(dir,'calls'), `setup ${JSON.stringify(args)}\n`)
  return Effect.succeed({outputs:{}, operations:{check:commit => Effect.sync(() => {
    appendFileSync(join(dir,'calls'), `check ${commit}\n`)
    return `${args.repository}@${args.revision}:${commit}`
  })}})
})

if (phase) {
  const disk = fileJournal(dir,{fenced:true})
  const args = phase === 'wrong' ? {...launch,repository:'other/repo'} : launch
  const run = Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(review,live,disk,args)
    if (phase === 'wrong') assert.fail('rebound an existing notebook')
    const check = key => host.client(key).operations.check(key)
    assert.equal(yield* check('A'),'studio/ink@7:A')
    if (phase !== 'first') assert.equal(yield* check('B'),'studio/ink@7:B')
    const log = yield* Effect.promise(() => disk.read(JSON.stringify(['Review','log']),0))
    assert.equal(log._tag,'read')
    const {state} = JSON.parse(log.entries[0].record).record
    assert.deepEqual(state.args,{repository:'studio/ink',revision:'7'})
    console.log(state.notebook)
  })))
  if (phase === 'wrong') await assert.rejects(run,/Startup arguments changed for Review/)
  else await run
} else {
  const folder = mkdtempSync(join(tmpdir(),'program-start-'))
  try {
    function start(phase) {
      const result = spawnSync(process.execPath,[import.meta.filename,folder,phase],{encoding:'utf8',timeout:15000})
      if (result.error) throw result.error
      assert.equal(result.status,0,result.stderr)
      return result.stdout.trim()
    }
    const identity = start('first')
    assert.ok(identity)
    const calls = () => readFileSync(join(folder,'calls'),'utf8').trim().split('\n')
    const setup = `setup ${JSON.stringify(launch)}`
    assert.deepEqual(calls(),[setup,'check A'])
    assert.equal(start('wrong'),'')
    assert.deepEqual(calls(),[setup,'check A'])
    assert.equal(start('resume'),identity)
    assert.deepEqual(calls(),[setup,'check A',setup,'check B'])
    assert.equal(start('again'),identity)
    assert.deepEqual(calls(),[setup,'check A',setup,'check B',setup])
    console.log('One notebook, rejected a different repository before setup; four processes, one check per commit.')
  } finally { rmSync(folder,{recursive:true,force:true}) }
}
