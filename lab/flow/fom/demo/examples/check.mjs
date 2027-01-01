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
  const ci = source('ci'), overnight = source('overnight'), remind = source('remind')
  const repair = 'examples/overnight/programs/repair.fab'
  mkdirSync(join(folder('overnight'),'programs'))
  writeFileSync(join(root,repair),readFileSync(join(project,repair)))
  const dependency = 'examples/ci/programs/checks.fab'
  const path = join(root,dependency)
  const checks = readFileSync(join(project,dependency),'utf8')
  mkdirSync(join(folder('ci'),'programs'))
  // A caller can itself be named checks.fab. Its errors must not be confused
  // with those of the operation it imports from this example room.
  for (const padding of ['', '\n']) {
    writeFileSync(path,padding + checks.replace('git, node','git, missing'))
    const result = play('ci',ci,[],'checks.fab')
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.ok(result.stderr.startsWith(`${dependency}:${padding ? 2 : 1}:17: Missing native Program missing`),result.stderr)
    assert.ok(result.stderr.includes(`Looked in the room of ${dependency}`))
  }
  for (const padding of ['', '\n']) {
    writeFileSync(path,padding + checks.replace('--commit','--sha'))
    const result = play('ci',ci)
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.ok(result.stderr.startsWith(`${dependency}:${padding ? 7 : 6}:16: Expected input flags: --commit`),result.stderr)
    assert.match(result.stderr,/@git:checkout/)
  }
  const mapped = checks.replace('  -> @node:test',
    '  -> { commit: $commit, directory: .directory }\n  -> @node:test')
  for (const padding of ['', '\n']) {
    writeFileSync(path,padding + mapped.replace('$commit','$typo'))
    const bad = play('ci',ci)
    assert.equal(bad.status,1)
    assert.equal(bad.stdout,'')
    assert.equal(bad.stderr,`${dependency}:${padding ? 9 : 8}:16: Unknown name $typo\nOperation arguments: $commit\n`)
  }
  writeFileSync(path,mapped)
  const repaired = play('ci',ci)
  assert.equal(repaired.status,0,repaired.stderr)
  assert.equal(repaired.stdout.match(/@node:test /g)?.length,2)
  assert.match(repaired.stdout,/reopen PR from disk .* failed/)
  writeFileSync(path,checks.replace('  -> @node:test\n',''))
  rejected('ci',ci,/supplies \{ commit, directory \}.*needs \{ commit, verdict, evidence \}/)
  // With no report consumer, a checkout alone is allowed. Don't invent a test.
  const onlyGit = play('ci',ci.replace('  -> @repo:report\n',''))
  assert.equal(onlyGit.status,0,onlyGit.stderr)
  assert.equal(onlyGit.stdout.match(/; no test/g)?.length,2)
  assert.doesNotMatch(onlyGit.stdout,/@node:test|; tested /)
  assert.match(onlyGit.stdout,/reopen PR from disk .* pending/)
  writeFileSync(path,checks.replace('as node','as runner').replace('@node:test','@runner:test'))
  const swapped = play('ci',ci,[],'checks.fab')
  assert.equal(swapped.status,0,swapped.stderr)
  assert.equal(swapped.stdout.match(/@runner:test /g)?.length,2)
  assert.doesNotMatch(swapped.stdout,/@node:test /)
  writeFileSync(path,checks)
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
