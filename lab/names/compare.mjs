import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compareVersion } from '../diagnostics/score.mjs'
import * as routing from './variants.mjs'
import * as law from './law-variants.mjs'

function compare(suites, limit, { valid, faulty }) {
  for (const suite of Object.keys(suites)) {
    const text = readFileSync(`${import.meta.dirname}/${suite}.test.mjs`, 'utf8')
    const lines = text.split('\n').filter(line => line.trim()).length
    assert.ok(lines <= limit, `${suite} exceeds the ${limit}-line budget: ${lines}`)
  }
  console.log('version', ...Object.keys(suites))
  for (const name of [...valid, ...faulty]) {
    compareVersion(import.meta.dirname, suites, name, valid.includes(name))
  }
}

compare({ builder: 3, blind: 3 }, 140, routing)
compare({ 'law-builder': 23, 'law-blind': 32 }, 100, law)
const follow = routing.sendCases
assert.equal(new Set([...routing.faulty, ...follow.faulty]).size, routing.faulty.length + follow.faulty.length)
compare({ 'routing-builder': 6, 'routing-blind': 12, representative: 4 }, 110, follow)
