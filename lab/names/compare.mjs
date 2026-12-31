import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compareVersion } from '../diagnostics/score.mjs'
import { valid, faulty } from './variants.mjs'

const suites = { builder: 3, blind: 3 }
for (const suite of Object.keys(suites)) {
  const text = readFileSync(`${import.meta.dirname}/${suite}.test.mjs`, 'utf8')
  const lines = text.split('\n').filter(line => line.trim()).length
  assert.ok(lines <= 140, `${suite} exceeds the 140-line budget: ${lines}`)
}
console.log('version', ...Object.keys(suites))
for (const name of [...valid, ...faulty]) {
  compareVersion(import.meta.dirname, suites, name, valid.includes(name))
}
