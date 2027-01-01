import assert from 'node:assert/strict'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { native, scripted } from '../checks.mjs'
import { run } from '../subject.mjs'

const source = name => readFileSync(join(process.env.FABSH_LAB_ROOT,'examples/ci',name),'utf8')
const caller = source('ci.fab')
export const child = source('programs/checks.fab')
const edits = {
  script: child,
  aliases: child.replace('as git','as tree').replace('@git:', '@tree:')
    .replace('as node','as runner').replace('@node:', '@runner:'),
  broken: child.replace('@node:test','@node:missing'),
  moved: child.replace('  -> @node:test','\n     -> @node:missing'),
  short: child.replace('  -> @node:test\n',''),
}

export async function observe([{mode,order}]) {
  const exits = [], calls = []
  const steps = [
    {op:'push',key:'A',author:'human',verdict:'passed'},
    {op:'push',key:'B',author:'agent',verdict:'failed'},
    ...[...order].map(key => ({op:'finish',key})),
    {op:'reopen'},
  ]
  function started({process:child}) {
    // Node publishes the child before spawnfile and spawnargs are populated.
    child.once('exit', code => {
      if (child.spawnfile === process.execPath && child.spawnargs.includes('--test')) exits.push(code)
    })
  }
  subscribe('child_process',started)
  try {
    const checks = mode === 'native' ? native : scripted({path:'checks.fab',text:edits[mode]})
    const states = await run(steps,caller,checks,call => calls.push(call))
    return [{states,exits,calls,error:null}]
  } catch (error) {
    if (!error.diagnostic) throw error
    const {path,line,column} = error.diagnostic.fields.location
    assert.ok(error.diagnostic.declared.code)
    return [{states:[],exits,calls,error:{path,line,column,code:error.diagnostic.declared.code}}]
  } finally { unsubscribe('child_process',started) }
}
