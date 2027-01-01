import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileJournal } from '@kampus/tea/node'

// Neither a returned promise nor a single flag proves both answers were
// applied before the cut. Inspect the native log with the worker stopped.
async function saved(dir, frame, alias) {
  const repo = fileJournal(join(dir,'children','repair','instances',alias),{fenced:true})
  const log = await repo.read(JSON.stringify(['Repair','log']),0)
  assert.equal(log._tag,'read')
  const records = log.entries.map(entry => JSON.parse(entry.record).record)
  const answers = records.filter(({msg}) => msg?._tag === 'step_ok' || msg?._tag === 'step_err')
  assert.equal(answers.length,2)
  assert.equal(frame.inner.length,2)
  for (const request of frame.inner) {
    assert.equal(request.notebook,records[0].state.notebook)
    const answer = answers.find(row => row.msg.cmd.id === request.id)
    assert.ok(answer && records.some(row => row._tag === 'applied' && row.sourceId === answer.id))
    const {msg} = answer
    assert.equal(msg.cmd.operation,'propose')
    assert.deepEqual(msg.cmd.input,request.input)
    if (request.input.id === '42') {
      assert.equal(msg._tag,'step_err')
      assert.deepEqual(msg.error.reply,{_tag:'NeedsDecision',reason:'Missing context'})
    } else {
      assert.equal(msg._tag,'step_ok')
      assert.deepEqual(msg.value.reply,{comment:request.input,patch:'sample patch'})
    }
  }
  return answers
}

export async function run([{mode,order}]) {
  const dir = mkdtempSync(join(tmpdir(),'overnight-repair-'))
  const read = name => readFileSync(join(dir,name),'utf8').trim()
  const frames = () => read('frames.ndjson').split('\n').map(line => JSON.parse(line))
  function start(phase) {
    const child = spawnSync(process.execPath,['--import','./observe.mjs','worker.mjs',dir,mode,order,phase],
      {cwd:import.meta.dirname,encoding:'utf8',timeout:20000})
    if (child.error) throw child.error
    assert.equal(child.signal,phase === 'cut' ? 'SIGKILL' : null,child.stderr)
    assert.equal(child.status,phase === 'cut' ? null : 0,child.stderr)
  }
  try {
    if (mode === 'lost' || mode === 'alias') {
      start('cut')
      const alias = mode === 'alias' ? 'other' : 'tool'
      const before = await saved(dir,frames()[0],alias)
      start('resume')
      start('inert')
      assert.deepEqual(await saved(dir,frames()[0],alias),before)
    } else start('direct')
    if (existsSync(join(dir,'error.json'))) return [{declared:null,error:JSON.parse(read('error.json')),frames:[]}]
    return [{declared:JSON.parse(read('declared.json')),error:null,frames:frames()}]
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
