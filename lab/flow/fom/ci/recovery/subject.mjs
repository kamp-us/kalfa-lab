import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileJournal } from '@kampus/tea/node'
import { pullRequest } from '../pull-request.mjs'

async function journal(folder) {
  const log = await fileJournal(folder,{fenced:true}).read(JSON.stringify(['Node','log']),0)
  assert.equal(log._tag,'read')
  return log.entries.map(entry => JSON.parse(entry.record).record)
}

// Verify the saved answer independently of the preload's cut signal. Never
// feed these observations into the process doing recovery.
async function frame(dir, key, phase) {
  const child = spawnSync(process.execPath,['--import','./observe.mjs','worker.mjs',dir,phase,key],
    {cwd:import.meta.dirname,encoding:'utf8',timeout:20000})
  if (child.error) throw child.error
  const cut = phase !== 'restart'
  assert.equal(child.signal,cut ? 'SIGKILL' : null,child.stderr)
  assert.equal(child.status,cut ? null : 0,child.stderr)
  const stop = cut ? 'cut' : child.stdout.trim()
  const rows = readFileSync(join(dir,'witness.ndjson'),'utf8').trim().split('\n').map(line => JSON.parse(line))
  const all = kind => rows.filter(row => row.kind === kind).map(row => row.data)
  const {reports,current} = pullRequest(dir).view()
  assert.deepEqual(reports,all('report'))
  const inner = all('inner')
  const marker = join(dir,'executions')
  const executions = existsSync(marker) ? readFileSync(marker,'utf8').trimEnd().split('\n') : []
  assert.equal(executions.length,all('start').length,'test executions differ from observed starts')
  for (const cwd of executions) assert.equal(cwd,inner[1].input.directory)
  if (cut) {
    const records = await journal(join(dir,'ci','instances','node'))
    const request = inner.at(-1)
    assert.equal(records[0].state.notebook,request.notebook)
    if (phase === 'before-send') {
      assert.ok(!records.some(row => row.msg?.id === request.id))
    } else {
      const answers = records.filter(row => row.msg?._tag === 'step_ok' && row.msg.cmd.id === request.id)
      assert.equal(answers.length,1)
      const [answer] = answers
      assert.ok(records.some(row => row._tag === 'applied' && row.sourceId === answer.id))
      assert.equal(answer.msg.cmd.operation,'test')
      assert.deepEqual(answer.msg.cmd.input,request.input)
      assert.deepEqual(answer.msg.value.reply,all('cut').at(-1))
      assert.equal(existsSync(request.input.directory),false)
      assert.deepEqual(all('run'),[{commit:current.commit,tested:current.commit,exit:key === 'A' ? 0 : 1}])
    }
  }
  return {stop,outer:all('outer'),inner,starts:all('start').length,exits:all('exit'),
    handlers:all('handler'),answers:all('answer'),reports,current}
}

export async function history(key, mode) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(),'lost-verdict-')))
  const node = join(dir,'ci','instances','node')
  try {
    const frames = []
    const step = async phase => frames.push(await frame(dir,key,phase))
    const first = { missing:'before-send', repeat:'repeat-cut' }
    await step(first[mode] ?? 'send-cut')
    const sha = pullRequest(dir).view().pushes[0].sha
    if (mode === 'away') {
      renameSync(node,join(dir,'original'))
      await step('restart')
      assert.notEqual((await journal(node))[0].state.notebook,frames[0].inner[1].notebook)
      renameSync(node,join(dir,'replacement'))
      renameSync(join(dir,'original'),node)
    }
    if (mode === 'again') await step('lookup-cut')
    await step('restart')
    await step('restart')
    return {sha,frames}
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
