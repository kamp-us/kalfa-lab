// Optional comparison with an installed product checkout. Never import it in the package.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import * as reader from '@kalfa/fabsh'
import { retained } from './retained.mjs'

const root = process.argv[2]
const product = await import(pathToFileURL(resolve(root, 'kalfa/fabsh/src/internal/read.ts')))
assert.deepStrictEqual(retained(reader), retained(product), 'retained hints differ')
const cwd = resolve(root, '.kalfa')
const scripts = globSync(['etc/**/*.fab', 'packs/fabrika/**/*.fab'], { cwd }).sort()
assert.ok(scripts.length, 'No product scripts found')
let checks = 0
for (const path of scripts) {
  const source = readFileSync(resolve(cwd, path), 'utf8')
  const handle = { path, revision: '4aa4bf94e' }
  const offsets = new Set([0, source.length])
  for (const { index, 0: text } of source.matchAll(/\S+/gu)) {
    offsets.add(index).add(index + Math.floor(text.length / 2)).add(index + text.length)
  }
  for (const cursor of offsets) {
    const prefix = source.slice(0, cursor)
    assert.deepStrictEqual(reader.read(prefix, 'script', handle), product.read(prefix, 'script', handle),
      `read ${path} at ${cursor}`)
    assert.deepStrictEqual(reader.hint(source, 'script', cursor, handle), product.hint(source, 'script', cursor, handle),
      `hint ${path} at ${cursor}`)
    checks++
  }
}
console.log(`${scripts.length} scripts: ${checks} prefix reads and ${checks} hints matched`)
