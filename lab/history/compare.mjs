import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { compareVersion } from '../diagnostics/score.mjs'
import { variants } from './variants.mjs'

// Inside the disposable packed consumer only. Keep the frozen tests unchanged.
const dir = `${import.meta.dirname}/challenge`
mkdirSync(dir, { recursive: true })
const suites = { 'mixed-builder': 4, 'mixed-blind': 5, unanswered: 1 }
copyFileSync(`${import.meta.dirname}/outcome.laws.ts`, `${dir}/outcome.laws.ts`)
for (const suite of Object.keys(suites)) {
  const file = `${suite}.test.mjs`
  const path = `${import.meta.dirname}/${file}`
  assert.ok(readFileSync(path, 'utf8').split('\n').filter(s => s.trim()).length <= 100)
  copyFileSync(path, `${dir}/${file}`)
}
writeFileSync(`${dir}/history.ts`, `
import { variants } from '../variants.mjs'
import { outcomes as read } from '../history.ts'
const version = variants[process.env.DIAGNOSTIC_VARIANT]
let calls = 0
export function outcomes(target, facts) {
  if (++calls > 48) throw new Error('Exceeded read budget')
  return version(read, target, facts)
}
`)
for (const name of Object.keys(variants)) {
  compareVersion(dir, suites, name, ['original', 'reverse-links'].includes(name))
}
