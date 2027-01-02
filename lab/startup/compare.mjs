import assert from 'node:assert/strict'
import { Program } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'
import { Effect, Schema as S } from 'effect'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'

const original = {name:'original', valid:true, wrap:open => open}
for (const [name, check] of Object.entries({builder,blind})) {
  for (const variant of [original,...variants]) {
    let attempts = 0
    const candidate = variant.wrap((...args) => { attempts++; return open(...args) })
    const miss = name === 'builder' && variant.name === 'round fractional depth'
    let errors = []
    try { await check(candidate) }
    catch (error) {
      if (!(error instanceof AggregateError)) throw error
      // A known failure to reopen under a changed configuration is a real
      // observation. A broken wrapper or arbitrary exception isn't.
      for (const {cause} of error.errors) {
        if (cause?.code !== 'ERR_ASSERTION' && cause?.message !== 'Startup arguments changed for Review') throw error
      }
      errors = error.errors.map(e => e.message)
    }
    assert.ok(attempts > 0 && attempts <= 22)
    console.log(name, variant.name, attempts, errors.length ? 'caught' : miss ? 'original miss' : 'accepted', ...errors)
    assert.equal(errors.length === 0, Boolean(variant.valid || miss))
  }
}

// The builder asked for an integer but initially only tried a string in its
// place. A number can also be invalid. Check a fraction and another case:
// a whole number outside JS's safe range. No setup or journal birth is allowed.
const configs = Program.make('Config', {
  args:{repository:S.NonEmptyString, options:S.Struct({branch:S.NonEmptyString, depth:S.Int})},
  operations:{},events:{},outputs:{},
})
async function invalid(candidate, depth) {
  const journal = memoryJournal({fenced:true})
  let setups = 0
  const setup = configs.implement(() => { setups++; return Effect.succeed({operations:{}, outputs:{}}) })
  const args = {repository:'studio/ink', options:{branch:'main', depth}}
  const result = await Effect.runPromiseExit(Effect.scoped(candidate(configs,setup,journal,args)))
  const log = await journal.read(JSON.stringify(['Config','log']),0)
  assert.equal(log._tag,'read')
  return [result._tag,setups,log.entries.length > 0]
}
const round = variants.find(v => v.name === 'round fractional depth').wrap(open)
const clamp = (program,setup,journal,args) => open(program,setup,journal,{
  ...args,options:{...args.options,depth:Math.min(Number.MAX_SAFE_INTEGER,args.options.depth)},
})
for (const [depth,broken] of [[1.5,round],[Number.MAX_SAFE_INTEGER + 1,clamp]]) {
  for (const variant of [original,...variants.filter(v => v.valid)]) {
    assert.deepEqual(await invalid(variant.wrap(open),depth),['Failure',0,false])
  }
  assert.deepEqual(await invalid(broken,depth),['Success',1,true])
}
console.log('Supplement: caught fractional rounding and integer clamping before either could start a Program.')
