import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(),'script-'))
const source = readFileSync(new URL('mixed.fab', import.meta.url), 'utf8')
function play(text) {
  const file = join(dir,'desk.fab')
  writeFileSync(file,text)
  const lines = execFileSync(process.execPath,[join(import.meta.dirname,'main.mjs'),file,
    'desk with { book: @can } as today'], {encoding:'utf8'}).trimEnd().split('\n')
  assert.equal(lines.shift(),'@book = @can')
  const at = name => lines.filter(line => line.trimStart().startsWith(name+' '))
    .map(line => JSON.parse(line.trimStart().slice(name.length+1)))
  assert.deepEqual(at('@thread:flag'),[{commentId:'42',reason:'Missing context'}])
  assert.deepEqual(at('@gate:verify').map(p=>p.comment.id), ['41'])
  const scans = ['A','B'].map(change => ({path:'./exports/mix.wav',change}))
  assert.deepEqual(at('@journal:record'),scans)
  assert.deepEqual(at('@digest:review'),scans.map(scan => ({...scan,
    notes:[{id:7,text:'./exports/mix.wav: check the bass'}]})))
  const reports = at('#reported')
  assert.deepEqual(reports, text.includes('events reported') ? scans.map(scan => ({...scan,ids:[7]})) : [])
  return lines.filter(line => line.startsWith('  @')).map(line => line.trim().split(' ')[0])
}
try {
  const indirect = source.replace('on @inbox#scanned (\n  -> @journal:record',
    'on @digest#reported (\n  -> { path: .path, change: .change }\n  -> @journal:record')
  assert.notEqual(source,indirect)
  for (const [indent,where] of [['','14:6'], ['\n    ','15:5']]) {
    const file = join(dir,'desk.fab')
    writeFileSync(file,source.replace('@journal:record',indent+'@journal:missing'))
    const result = spawnSync(process.execPath,[join(import.meta.dirname,'main.mjs'),file,
      'desk with { book: @can } as today'], {encoding:'utf8', env:{...process.env,FABSH_LAB_ROOT:dir}})
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.equal(result.stderr,`desk.fab:${where}: Missing operation @journal:missing\nAvailable calls: @journal:record\n`)
  }
  const calls = play(source)
  const viaReport = play(indirect)
  assert.deepEqual(play(indirect.replace('events reported @digest#reported','')),viaReport)
  // Compare the observed order in this sequential room, not a language guarantee.
  assert.deepEqual(calls.slice(0,2), ['@journal:record','@digest:review'])
  assert.deepEqual(viaReport.slice(0,2), ['@digest:review','@journal:record'])
  console.log('six renamed starts: Audit heard both scans directly or via Brief, with and without outside forwarding')
} finally { rmSync(dir,{recursive:true,force:true}) }
