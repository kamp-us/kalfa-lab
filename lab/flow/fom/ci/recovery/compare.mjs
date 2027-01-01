import { compareSuites } from '../../prompt/comparison.mjs'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { history } from './subject.mjs'
import { variants } from './variants.mjs'

// Only the first sends introduce IDs. Don't normalize an invented lookup ID.
function normalize(rows) {
  return rows.map(row => {
    const first = row.frames[0]
    const ids = new Map([...first.outer,...first.inner].map(({id},i) => [id,i]))
    return JSON.parse(JSON.stringify(row, (key,value) => key === 'id' ? ids.get(value) ?? value : value))
  })
}
const run = async ([{key,mode}]) => [await history(key,mode)]
await compareSuites({builder,blind,run,variants,normalize,budget:{jobs:6,steps:6}})
