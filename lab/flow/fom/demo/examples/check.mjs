import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const project = process.env.FABSH_LAB_ROOT
const root = mkdtempSync(join(tmpdir(),'example rooms '))
const source = room => readFileSync(join(project,'examples',room,`${room}.fab`),'utf8')
const folder = name => join(root,'examples',name)
const main = join(import.meta.dirname,'../main.mjs')
function play(room, text, args=[], filename='trial.fab') {
  const file = join(folder(room),filename)
  writeFileSync(file,text)
  const result = spawnSync(process.execPath,[main,file,...args],{
    cwd:folder('remind'),encoding:'utf8',env:{...process.env,FABSH_LAB_ROOT:root},
  })
  if (result.error) throw result.error
  assert.equal(result.signal,null)
  return result
}
function rejected(room, text, reason, ...args) {
  const result = play(room,text,args)
  assert.equal(result.status,1,result.stderr)
  assert.equal(result.stdout,'')
  assert.match(result.stderr,reason)
}
try {
  for (const room of ['ci','overnight','remind','other']) mkdirSync(folder(room),{recursive:true})
  const checks = readFileSync(join(project,'examples/ci/checks.fab'),'utf8')
  writeFileSync(join(folder('ci'),'checks.fab'),checks)
  const ci = source('ci'), overnight = source('overnight'), remind = source('remind')
  // Identical text and filename in a different room must not silently find
  // the missing import in a sibling or fall back to the caller's Programs.
  rejected('overnight',ci,/Missing native Program github/)
  const explicit = 'trial as today'
  assert.match(play('overnight',overnight,[explicit]).stdout,/@verifier:verify /)
  rejected('ci',overnight,/Missing native Program feedback/,explicit)
  // Earlier the synthetic caller parsed a filename as source. These three
  // legal filenames failed before the script was even checked.
  for (const [room,script,name,expected] of [
    ['overnight',overnight,'from.fab',/@pr:flag /],
    ['remind',remind,'use.fab',/#reported /],
    ['ci',ci,'trial.v1.fab',/reopen PR from disk .* failed/],
  ]) {
    const renamed = play(room,script,[],name)
    assert.equal(renamed.status,0,renamed.stderr)
    assert.match(renamed.stdout,expected)
  }
  rejected('ci',ci.replace('@ci:run','@ci:verify'),/Available calls: @ci:run\n$/)
  rejected('overnight',overnight.replace('@verifier:verify','@verifier:run'),/Available calls: @verifier:verify\n$/)
  rejected('ci',ci,/Expected a literal trial start/, 'ci as today')
  rejected('remind',remind,/Missing requirement @book/,'trial as today')
  rejected('other',remind,/Missing requirement @book/)
  // The sample caller is for Remind's folder, not a language default.
  const changed = play('remind',remind.replace('./exports','./renders'))
  assert.equal(changed.status,0,changed.stderr)
  const reports = changed.stdout.split('\n').filter(line => line.startsWith('#reported '))
  assert.deepEqual(reports.map(line => JSON.parse(line.slice(10))),['A','B'].map(change => ({change,path:'./renders/mix.wav',ids:[]})))
  console.log('Same filename, different imports. Wrong room, wrong operation and missing explicit bindings rejected; edited path reached both reports.')
} finally { rmSync(root,{recursive:true,force:true}) }
