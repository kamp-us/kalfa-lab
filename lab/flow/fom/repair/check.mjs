import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Exercise the actual file launcher. A correct interpreter with a launcher
// that always picks native Repair would still pass the worker comparison.
const root = mkdtempSync(join(tmpdir(),'repair-files-'))
const read = file => readFileSync(join(process.env.FABSH_LAB_ROOT,file),'utf8')
const caller = 'examples/overnight/overnight.fab'
const child = 'examples/overnight/programs/repair.fab'
const source = read(caller), repair = read(child)
const main = join(import.meta.dirname,'../demo/main.mjs')
function play(script, outer = source) {
  writeFileSync(join(root,child),script)
  writeFileSync(join(root,caller),outer)
  const trace = mkdtempSync(join(root,'trace-'))
  const preload = join(import.meta.dirname,'observe.mjs')
  const result = spawnSync(process.execPath,['--import',preload,main,caller],{
    cwd:root,encoding:'utf8',env:{...process.env,FABSH_LAB_ROOT:root,REPAIR_LAUNCH_TRACE:trace},timeout:20000,
  })
  if (result.error) throw result.error
  assert.equal(result.signal,null)
  const {inner} = JSON.parse(readFileSync(join(trace,'frames.ndjson'),'utf8'))
  return {...result, calls:inner.map(({method,alias,input}) => [method,alias,input.id])}
}
function reject(script, outer, message) {
  const result = play(script,outer)
  assert.equal(result.status,1,result.stdout)
  assert.deepEqual(result.calls,[])
  assert.equal(result.stdout,'')
  assert.equal(result.stderr.trim(),message)
}
try {
  mkdirSync(join(root,'examples/overnight/programs'),{recursive:true})
  const original = play(repair)
  assert.equal(original.status,0,original.stderr)
  assert.deepEqual(original.calls,[['send','tool','41'],['send','tool','42']])
  const unrelated = play(repair.replace('@tool:propose','@tool:missing'),`from . use feedback
feedback as pr
on @pr#commented ( -> { commentId: .id, reason: .body } -> @pr:flag )`)
  assert.equal(unrelated.status,0,unrelated.stderr)
  assert.deepEqual(unrelated.calls,[])
  assert.match(unrelated.stdout,/@pr:flag /)
  for (const padding of ['', '\n']) {
    reject(padding + repair.replace('@tool:propose','@tool:missing'),source,
      `${child}:${padding ? 7 : 6}:6: Missing operation @tool:missing\nAvailable calls: @tool:propose`)
  }
  const renamed = repair.replace('operations propose','operations suggest').replaceAll('tool','second')
  reject(renamed,source,`${caller}:8:15: Missing operation @repair:propose\nAvailable calls: @repair:suggest`)
  const result = play(renamed,source.replace('@repair:propose','@repair:suggest'))
  assert.equal(result.status,0,result.stderr)
  assert.deepEqual(result.calls,[['send','second','41'],['send','second','42']])
  const calls = result.stdout.trimEnd().split('\n').filter(line => line.startsWith('  @'))
  assert.deepEqual(calls.map(line => line.trim().split(' ')[0]),
    ['@repair:suggest','@verifier:verify','@repair:suggest','@pr:flag'])
  assert.equal(JSON.parse(calls[1].split('@verifier:verify ')[1]).comment.id,'41')
  assert.deepEqual(JSON.parse(calls[3].split('@pr:flag ')[1]),{commentId:'42',reason:'Missing context'})
  const missing = source.replace('$comment ->','->').split('\n  on NeedsDecision')[0] + ')\n'
  for (const padding of ['', '\n']) {
    reject(repair,padding + source.replace('on NeedsDecision','on Other'),
      `${caller}:${padding ? 12 : 11}:3: Call must declare tagged error Other\n@repair:propose can return NeedsDecision. Use on NeedsDecision instead of on Other.`)
    reject(repair,padding + missing,
      `${caller}:${padding ? 9 : 8}:6: Unhandled NeedsDecision from @repair:propose\nAdd on NeedsDecision inside this event handler.`)
  }
  console.log('Edited child checked before launch; renamed operation sent 41 to Verify and flagged 42.')
} finally { rmSync(root,{recursive:true,force:true}) }
