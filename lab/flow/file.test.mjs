import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

// Exercise the same entry point as the restart replay, without changing its file.
test('a missing handler in the actual file stops the host before opening any Program', async t => {
  const dir = mkdtempSync(join(import.meta.dirname, '../submission-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const file of ['host.ts', 'overnight.ts', 'flow.ts', 'compile.ts', 'overnight.fab']) {
    copyFileSync(join(import.meta.dirname, file), join(dir, file))
  }
  const { start } = await import(pathToFileURL(join(dir, 'host.ts')).href)
  const store = join(dir, 'journal')
  const file = join(dir, 'overnight.fab')
  const source = readFileSync(file, 'utf8')
  const prefix = 'on @pr#commented ( -> @repair:propose -> @checks:verify'
  let opened = 0
  const observeOpen = (_, journal) => { opened++; return journal }
  for (const [body, problem] of [
    [`${prefix} )`, /error handler/],
    [`${prefix} on WrongTag -> @pr:flag )`, /WrongTag/],
  ]) {
    writeFileSync(file, body)
    assert.throws(() => start(store, undefined, {}, undefined, observeOpen), problem)
    assert.equal(opened, 0)
    assert.equal(existsSync(store), false)
  }
  writeFileSync(file, source)
  const result = await start(store, undefined, {}, undefined, observeOpen)
  assert.deepEqual(result.statuses, [])
  assert.equal(opened, 3)
})
