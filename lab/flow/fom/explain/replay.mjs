import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect } from './record.ts'
import { explain, format } from './explain.ts'

// One caller with access to this directory. The inspector has no host or script runner.
export function read(root, id) {
  const view = inspect(id, { load(key) {
    const path = join(root, `draft-${Buffer.from(key).toString('base64url')}.json`)
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
  } })
  return view && explain(view)
}

export function runIn(root) {
  return (action, id, current, mode, input = '') => JSON.parse(execFileSync(process.execPath,
    ['../original/room.mjs', root, action, id, current, mode, input, '--explain'],
    { cwd: import.meta.dirname, encoding: 'utf8', timeout: 15000 }))
}

if (import.meta.main) {
  const root = mkdtempSync(join(tmpdir(), 'explain-'))
  try {
    const run = runIn(root)
    for (const [id, text] of [['a', ' '], ['b', 'check src/cart.ts']]) {
      for (const step of [['draft', id, 'A', 'lost', text], ['restore', id, 'B', 'lost-editor'], ['restore', id, 'B', 'live']]) {
        const result = run(...step)
        const report = read(root, id)
        console.log(`\n${result} · @mine now names ${step[2]}`)
        console.log(format(report))
        console.log(JSON.stringify(report))
      }
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
}
