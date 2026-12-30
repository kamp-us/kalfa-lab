// Install wrappers in a disposable copy, never inside pnpm's store. All other
// exports and the implementation underneath come from the packed consumer.
import assert from 'node:assert/strict'
import { copyFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compareVersion } from '../score.mjs'

const totals = { 'builder-locations': 6, 'blind-locations': 5, 'equal-locations': 2 }
const dir = 'locations'
const pkg = 'node_modules/@kalfa/diagnostics'
const copy = `${dir}/${pkg}`
const dist = `${copy}/dist`
cpSync(pkg, copy, { recursive: true, dereference: true })
for (const suite of ['builder-locations', 'blind-locations']) {
  const files = [`${suite}.test.mjs`, `${suite}.ts`]
  const lines = files.flatMap(file => readFileSync(file, 'utf8').split('\n')).filter(line => line.trim())
  assert.ok(lines.length <= 200, `${suite}: ${lines.length} nonblank lines exceed the 200-line budget`)
  copyFileSync(files[0], `${dir}/${files[0]}`)
}

for (const file of ['equal-locations.test.mjs', 'command.ts']) copyFileSync(file, `${dir}/${file}`)

const manifest = JSON.parse(readFileSync(`${copy}/package.json`, 'utf8'))
for (const [module, method] of [['Diagnostic', 'carry'], ['Diagnostics', 'report']]) {
  writeFileSync(`${dist}/${module}.mjs`, `export * from './${module}.js'\nexport { ${method} } from './variants.mjs'\n`)
  manifest.exports[`./${module}`].default = `./dist/${module}.mjs`
}
writeFileSync(`${copy}/package.json`, JSON.stringify(manifest))
copyFileSync(new URL('variants.mjs', import.meta.url), `${dist}/variants.mjs`)
const { versions } = await import(pathToFileURL(resolve(dist, 'variants.mjs')))
console.log('version', ...Object.keys(totals))
for (const [name, valid] of Object.entries(versions)) compareVersion(dir, totals, name, valid)
