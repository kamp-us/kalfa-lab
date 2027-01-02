import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'
import { openFile } from '../demo/main.mjs'
import { log } from '../composition/programs.mjs'
import { dispatcher } from '../demo/session.mjs'

const folder = 'examples/overnight/configured'
const source = file => readFileSync(join(process.env.FABSH_LAB_ROOT,folder,file),'utf8')
const outer = source('overnight.fab'), inner = source('programs/repair.fab')
const root = mkdtempSync(join(tmpdir(),'script-args-'))
const path = join(root,folder,'overnight.fab'), child = join(root,folder,'programs/repair.fab')
const first = 'overnight --repository ink --intent "Fix startup" --scope lab/flow as night'
const second = first.replace('lab/flow','packages/program')
const job = () => mkdtempSync(join(root,'job-'))
const calls = rows => rows.filter(row => row.msg?._tag === 'call').map(row => row.msg.input)
const original = process.env.FABSH_LAB_ROOT
try {
  process.env.FABSH_LAB_ROOT = root
  mkdirSync(join(root,folder,'programs'),{recursive:true})
  writeFileSync(path,outer)
  writeFileSync(child,inner)
  function reject(command, message) {
    const dir = job()
    assert.throws(() => openFile(dir,path,command),message)
    assert.deepEqual(readdirSync(dir),[])
  }
  reject(first.replace('--intent "Fix startup" ',''),/Missing argument --intent/)
  reject(first.replace('lab/flow','""'),/Invalid argument --scope/)
  reject(first.replace('lab/flow','$scope'),/Invalid argument --scope/)
  for (const padding of ['', '\n  ']) {
    const broken = outer.replace('$scope',padding+'$scop')
    writeFileSync(path,broken)
    const lines = broken.slice(0,broken.indexOf('$scop')).split('\n')
    reject(first, error => {
      assert.equal(error.message,'Unknown name $scop')
      assert.equal(error.diagnostic.declared.code,'fabsh/unknown-name')
      assert.deepEqual(error.diagnostic.fields.location,{
        _tag:'repo',path:`${folder}/overnight.fab`,line:lines.length,column:lines.at(-1).length+1,
      })
      assert.match(error.diagnostic.fields.hint,/\$scope\b/)
      return true
    })
  }
  writeFileSync(path,outer)
  writeFileSync(child,inner.replace('patcher --repository $repository','patcher --repository ""').replace('args --repository',''))
  reject(first,/Invalid argument --repository for patcher/)
  writeFileSync(child,inner.replace('patcher --repository $repository as tool',
    'patcher --repository $repository as tool\npatcher --repository "" as other'))
  reject(first,/Invalid argument --repository for patcher/)
  writeFileSync(child,inner)

  // Two living instances of the same file and same alias. Only scope differs.
  // Process-wide state would leak the last start into the first handler.
  const left = job(), right = job()
  const reopen = openFile(left,path,first)
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const a = yield* reopen, b = yield* openFile(right,path,second)
    a.plan.startup.intent = 'Changed after open'
    a.plan.starts[0].args.repository = 'Other repository'
    function receive({plan,job,client}) {
      const saved = new Map()
      const dispatch = dispatcher(plan,job,client,{
        progress:{load:key => saved.get(key),save:(key,state) => saved.set(key,structuredClone(state))}, publish(){},
      })
      return id => Effect.gen(function* () {
        yield* job.hosts.get('pr').call('send',id,'receive',{id,revision:`rev-${id}`,body:'Start here',url:'local'})
        yield* Effect.promise(() => dispatch())
      })
    }
    const one = receive(a), two = receive(b)
    yield* one('41'); yield* two('41'); yield* two('42'); yield* one('42')
  })))
  await Effect.runPromise(Effect.scoped(reopen))
  for (const [dir,scope] of [[left,'lab/flow'],[right,'packages/program']]) {
    const reviews = ['41','42'].map(id => ({revision:`rev-${id}`,scope,intent:'Fix startup',problem:'Start here'}))
    assert.deepEqual(calls(await log(dir,'children/repair/instances/tool',{name:'Patcher'})),reviews)
    const verified = calls(await log(dir,'instances/verifier',{name:'Checks'}))
    assert.deepEqual(verified.map(({patch,...rest}) => rest),reviews.map(review => ({repository:'ink',...review})))
  }
  console.log('Same script and alias, same comments, two live scopes. Each patcher and verifier got only its own values.')
} finally {
  process.env.FABSH_LAB_ROOT = original
  rmSync(root,{recursive:true,force:true})
}
