import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { compareVersion } from '../diagnostics/score.mjs'
import { variants as readers } from './variants.mjs'
import { variants as checks } from './receipt-variants.mjs'

// Only inside the disposable packed consumer. Replace one import per comparison.
function compare({ module, symbol, variants, versions, valid, suites, lines, calls }) {
  const dir = `${import.meta.dirname}/${symbol}-challenge`
  mkdirSync(dir, { recursive: true })
  for (const suite of Object.keys(suites)) {
    const file = `${suite}.test.mjs`
    const path = `${import.meta.dirname}/${file}`
    assert.ok(readFileSync(path, 'utf8').split('\n').filter(s => s.trim()).length <= lines)
    copyFileSync(path, `${dir}/${file}`)
  }
  if (module === 'history.ts') copyFileSync(`${import.meta.dirname}/outcome.laws.ts`, `${dir}/outcome.laws.ts`)
  writeFileSync(`${dir}/${module}`, `
import { variants } from '../${variants}'
import { ${symbol} as real } from '../${module}'
const version = variants[process.env.DIAGNOSTIC_VARIANT]
let count = 0
export function ${symbol}(...args) {
  if (++count > ${calls}) throw new Error('Exceeded call budget')
  return version(real, ...args)
}
`)
  console.log(symbol, ...Object.keys(suites))
  for (const name of Object.keys(versions)) compareVersion(dir, suites, name, valid.includes(name))
}

compare({ module: 'history.ts', symbol: 'outcomes', variants: 'variants.mjs', versions: readers,
  valid: ['original', 'reverse-links'], lines: 100, calls: 48,
  suites: { 'mixed-builder': 4, 'mixed-blind': 5, unanswered: 1, links: 2 } })
compare({ module: 'outcome.laws.ts', symbol: 'agreesWith', variants: 'receipt-variants.mjs', versions: checks,
  valid: ['original', 'copy'], lines: 60, calls: 32,
  suites: { 'receipt-builder': 11, 'receipt-blind': 6, 'receipt-scope': 1 } })
