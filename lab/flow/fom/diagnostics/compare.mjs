import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compareVersion } from './score.mjs'
import { good, bad, adviceFaults } from './variants.mjs'

const suites = { builder: 21, blind: 16 }
for (const name of Object.keys(suites)) {
  const lines = readFileSync(`${name}.test.mjs`, 'utf8').split('\n').filter(s => s.trim())
  assert.ok(lines.length <= 140, `${name}: ${lines.length} nonblank lines`)
}
const all = { ...suites, advice: 4 }
console.log('report', ...Object.keys(all))
for (const name of [...good, ...bad, ...adviceFaults]) compareVersion('.', all, name, good.includes(name))
