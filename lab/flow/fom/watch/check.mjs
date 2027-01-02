import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { playFile } from '../demo/main.mjs'
import { Watch, Audit } from '../composition/plan.mjs'
import { emissions, log } from '../composition/programs.mjs'
import { run } from '../prompt/subject.mjs'
import { run as watch } from './subject.mjs'

// Hold both names still, swap their paths, then give both the same directory.
// Each receives the same candidates. Neither name should choose the result.
const exportsPath = './exports', rendersPath = './renders'
const candidates = ['A','B'].flatMap(change => [exportsPath,rendersPath].map(dir => ({path:dir+'/mix.wav',change})))
const calls = rows => rows.filter(row => row.msg?._tag === 'call').map(row => row.msg.input)
const matching = directory => candidates.filter(({path}) => path === directory+'/mix.wav')
const root = mkdtempSync(join(tmpdir(),'watch-check-'))
const project = process.env.FABSH_LAB_ROOT
try {
  process.env.FABSH_LAB_ROOT = root
  const file = join(root,'pair.fab')
  const pair = (first,second) => `from . use watch, audit
watch --path "${first}" as left
watch --path "${second}" as right
audit as one
audit as two
on @left#scanned ( -> @one:record )
on @right#scanned ( -> @two:record )`
  for (const [left,right] of [[exportsPath,rendersPath],[rendersPath,exportsPath],[rendersPath,rendersPath]]) {
    const dir = mkdtempSync(join(root,'job-'))
    writeFileSync(file,pair(left,right))
    await playFile(dir,file)
    const ids = new Set()
    for (const [alias,recipient,path] of [['left','one',left],['right','two',right]]) {
      const rows = await log(dir,`instances/${alias}`,Watch)
      assert.equal(rows[0]?._tag,'birth')
      assert.deepEqual(rows[0].state.args,{path})
      ids.add(rows[0].state.notebook)
      assert.deepEqual(calls(rows),candidates)
      assert.deepEqual(emissions(rows),matching(path).map(data => ({_tag:'event',name:'scanned',data})))
      assert.deepEqual(calls(await log(dir,`instances/${recipient}`,Audit)),matching(path))
    }
    assert.equal(ids.size,2)
  }
  for (const pad of ['', '\n  ']) {
    const dir = mkdtempSync(join(root,'bad-'))
    writeFileSync(file,pair(exportsPath,'./typo').replace('watch --path "./typo"',pad+'watch --path "./typo"'))
    await assert.rejects(playFile(dir,file), error => {
      assert.equal(error.diagnostic.declared.code,'fabsh/invalid-argument')
      assert.deepEqual(error.diagnostic.fields.location,{_tag:'repo',path:'pair.fab',line:pad ? 4 : 3,column:pad ? 16 : 14})
      assert.match(error.diagnostic.fields.hint,/exports.*renders/)
      return true
    })
    assert.deepEqual(readdirSync(dir),[])
  }
} finally {
  process.env.FABSH_LAB_ROOT = project
  rmSync(root,{recursive:true,force:true})
}
console.log('Two independent Watch journals and Audit recipients; bad second path stopped both before setup.')

// Both independent histories used the same alias/path pairs. An implementation
// choosing the directory by alias passed both. Cross those pairs explicitly.
for (const [alias,directory] of [['files',rendersPath],['incoming',exportsPath]]) {
  const path = `${directory}/mix.wav`
  const rows = await watch([{op:'start',alias,directory},{op:'scan',path},{op:'restart'},{op:'scan',path}])
  for (const row of rows) assert.deepEqual(row.args,{path:directory})
  assert.deepEqual(rows.map(row => row.events.length),[0,1,1,2])
  assert.deepEqual(rows.at(-1).reports.map(report => report.path),[path,path])
}

// A single external change may be relevant to two instances. Their events
// must not share a delivery ID or suppress each other when the job reopens.
const template = readFileSync(new URL('../remind/remind.fab',import.meta.url),'utf8')
const both = template.replace('brief as report',
  'watch --path "./exports" as second\nwatch --path "./exports" as quiet\nbrief as report')
  + '\n' + template.slice(template.indexOf('on @files')).replace('@files', '@second')
const scan = {op:'scan',path:'./exports/mix.wav'}
const rows = await run([
  {op:'edit',source:both}, {op:'open',client:'a'},
  {op:'line',client:'a',text:'remind with { book: @mine } as today'},
  {op:'close',client:'a'}, scan, {op:'restart'}, scan,
], async (dir, step, row) => {
  // Even without an interested handler, a started Watch gets the change.
  const quiet = await log(dir,'instances/quiet',Watch)
  assert.deepEqual(emissions(quiet).map(e => e.data.change),
    row.reports.filter((_,i) => i%2 === 0).map(report => report.change))
})
assert.equal(rows[2].reply.kind,'started')
assert.deepEqual(rows.map(row => row.reports.length), [0,0,0,0,2,2,4])
const changes = rows.at(-1).reports.map(row => row.change)
assert.equal(changes[0],changes[1])
assert.equal(changes[2],changes[3])
assert.notEqual(changes[0],changes[2])
console.log('Two watches of the same directory, one change twice around restart, four reports.')
