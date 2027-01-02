import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'
import { live } from '../prompt/live.mjs'
import { log } from '../composition/programs.mjs'

const original = process.env.FABSH_LAB_ROOT
const root = realpathSync(mkdtempSync(join(tmpdir(),'ask-')))
const folder = 'examples/questions', file = join(root,folder,'decision.fab')
const source = readFileSync(join(original,folder,'decision.fab'),'utf8')
mkdirSync(join(root,folder),{recursive:true})
process.env.FABSH_LAB_ROOT = root
const visit = (dir,fn) => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const submit = yield* live(dir,file)
  yield* Effect.promise(() => fn(submit))
})))
const line = text => ({op:'line',text})
const start = line('decision as desk')
const scan = {op:'scan', path:'./exports/b.wav'}
const list = {op:'questions'}
const history = {op:'answers',all:true}
const input = (q,decision) => ({change:q.data.change,decision})
const reply = (q,decision,operation='choose') => ({op:'reply',id:q.id,
  text:`@desk:${operation} --decision ${decision} --change ${q.data.change}`})
const read = path => JSON.parse(readFileSync(path,'utf8'))

async function walkthrough(dir, child, sibling) {
  // Both independent checks use desk -> right, queue -> left and resolve.
  // Cross the target with the same caller. Keep both subjects working.
  const decision = source.replaceAll('@right',`@${child}`).replace('resolve','choose')
    .replace('on @files#scanned',`on @files#scanned -> @${sibling}:review\non @files#scanned`)
  writeFileSync(file,decision)
  let first, second, third
  await visit(dir, async submit => {
    assert.equal((await submit(start)).kind,'started')
    assert.deepEqual(await submit(list),[])
    await submit(scan)
    await submit(scan)
    let open
    await assert.doesNotReject(async () => { open = await submit(list) },'Both questions must be readable')
    assert.equal(open.length,2)
    ;[first,second] = open
    assert.notEqual(first.id,second.id)
    assert.notEqual(first.data.change,second.data.change)
    for (const q of open) assert.deepEqual([q.actor,q.operation,q.data.path],['desk','choose',scan.path])
  })
  writeFileSync(file,source) // This offered file must not replace the saved job.
  const calls = join(dir,'calls.json')
  await visit(dir, async submit => {
    assert.deepEqual(await submit(list),[first,second])
    const fresh = reply(first,'keep')
    for (const wrong of [reply(first,'keep','resolve'),reply(second,'typo'),line(fresh.text),
      {...fresh,id:second.id},{...fresh,id:'unknown'},{...fresh,text:'@mine:save --text no'}]) {
      assert.equal((await submit(wrong)).kind,'error')
      assert.deepEqual(read(calls),[])
    }
    assert.deepEqual(await submit(list),[first,second])
    assert.deepEqual(await submit(fresh),{kind:'success',value:input(first,'keep')})
    await submit(scan)
    const open = await submit(list)
    assert.equal(open.length,2)
    third = open[1]
    assert.deepEqual(open,[second,third])
    assert.equal(new Set([first.id,second.id,third.id]).size,3)
    assert.equal((await submit(reply(first,'redo'))).kind,'error')
    assert.deepEqual(await submit(reply(third,'redo')),{kind:'success',value:input(third,'redo')})
  })
  await visit(dir, async submit => {
    assert.deepEqual(await submit(list),[second])
    assert.deepEqual((await submit(history)).map(row => row.reply.value),[input(first,'keep'),input(third,'redo')])
    for (const alias of [child,sibling]) {
      const rows = await log(dir,`instances/${alias}`,{name:'Reviewer'})
      const applied = new Set(rows.filter(r => r._tag === 'applied').map(r => r.sourceId))
      const results = rows.filter(r => applied.has(r.id) && r.msg?._tag === 'step_ok').map(r => r.msg)
      assert.deepEqual(results.filter(r => r.cmd.operation === 'review').map(r => r.cmd.input),[first.data,second.data,third.data])
      const accepted = alias === child ? [input(first,'keep'),input(third,'redo')] : []
      assert.deepEqual(results.filter(r => r.cmd.operation === 'answer').map(r => r.cmd.input),accepted)
      if (accepted.length) assert.deepEqual(results.at(-1).value.writes['["decisions"]'],accepted)
    }
  })
  // An absent receipt file is different from a new job with no answers.
  renameSync(calls,calls+'.original')
  await assert.rejects(visit(dir,async () => assert.fail('Lost answer history admitted')),/Missing question answer history/)
  renameSync(calls+'.original',calls)
  await visit(dir,async submit => assert.deepEqual(await submit(list),[second]))
}

try {
  for (const [child,sibling] of [['left','right'],['right','left']]) {
    await walkthrough(mkdtempSync(join(root,'job-')),child,sibling)
  }
  const bad = mkdtempSync(join(root,'bad-'))
  await visit(bad,async submit => {
    for (const [location,s] of [['7:19',source],['9:23',source.replace('on @right#asks','\n\n    on @right#asks')]]) {
      writeFileSync(file,s.replace('resolve @right','resolve @left'))
      const result = await submit(start)
      assert.equal(result.kind,'error')
      assert.ok(result.message.includes(`decision.fab:${location}:`),result.message)
      assert.match(result.message,/operations resolve @right:answer/)
      for (const name of ['job.json','instances','calls.json']) assert.ok(!existsSync(join(bad,name)))
    }
    for (const [text,reason] of [
      [source.replace(/operations .*\n/,''), /forward @right:answer/],
      [source.replace(/on @files.*\non @right#asks/,'on @files#scanned'), /same reviewer/i],
      [source.replace('@right#asks','@left#asks'), /same reviewer/i],
    ]) {
      writeFileSync(file,text)
      assert.match((await submit(start)).message,reason)
      assert.ok(!existsSync(join(bad,'instances')))
    }
    writeFileSync(file,source.replace('on @files#scanned', 'on @files#scanned -> @right:review\non @files#scanned'))
    assert.equal((await submit(start)).kind,'started')
    await submit(scan)
    const open = await submit(list)
    assert.equal(open.length,2)
    for (const question of open) assert.equal((await submit(reply(question,'keep','resolve'))).kind,'success')
    assert.deepEqual(await submit(list),[])
  })
  console.log('Both reviewers waiting on the same edits, crossed aliases, third edit, missing receipts and moved mismatch checked.')
} finally {
  process.env.FABSH_LAB_ROOT = original
  rmSync(root,{recursive:true,force:true})
}
