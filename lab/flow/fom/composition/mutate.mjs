import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Keep the engine at its original depth so spawned sessions resolve the same
// dependencies, but load the edited worker even after a restart.
export async function withMutation(adapterDir, from, to, test) {
  const copy = mkdtempSync(join(import.meta.dirname, '../composition-test-'))
  try {
    for (const file of ['subject.mjs', 'runtime.mjs', 'plan.mjs', 'programs.mjs']) {
      copyFileSync(join(import.meta.dirname, file), join(copy, file))
    }
    const adapter = readFileSync(join(adapterDir, 'subject.mjs'), 'utf8')
    const engine = '../composition/subject.mjs'
    assert.equal(adapter.split(engine).length, 2, 'expected one composition import')
    const entry = join(copy, 'adapter.mjs')
    writeFileSync(entry, adapter.replace(engine, './subject.mjs'))

    let matches = 0
    for (const file of ['runtime.mjs', 'programs.mjs']) {
      const path = join(copy, file)
      const source = readFileSync(path, 'utf8')
      matches += source.split(from).length - 1
      if (source.includes(from)) writeFileSync(path, source.replace(from, () => to))
    }
    assert.equal(matches, 1, `expected one mutation target: ${from}`)
    return await test(await import(pathToFileURL(entry)))
  } finally { rmSync(copy, {recursive:true, force:true}) }
}
