import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const main = fileURLToPath(new URL('../main.mjs', import.meta.url))
const rooms = ['ci', 'overnight', 'remind']
const edits = {
  'omit-report': ['ci', '  -> @repo:report\n', ''],
  missing: ['ci', '@repo:report', '@repo:missing'],
  moved: ['ci', '  -> @repo:report', '  ->\n    @repo:missing'],
  revision: ['overnight', '$comment.id', '$comment.revision'],
}

export async function run({room, name = room, cwd, start, edit}) {
  assert.ok(rooms.includes(room) && (cwd === undefined || rooms.includes(cwd)))
  assert.match(name, /^[A-Za-z]+$/)
  const root = mkdtempSync(join(tmpdir(), 'fabsh-examples-'))
  try {
    const sources = new Map()
    for (const key of rooms) {
      const folder = join('examples', key)
      const path = join(folder, `${key}.fab`)
      const text = readFileSync(join(process.env.FABSH_LAB_ROOT, path), 'utf8')
      sources.set(key, text)
      mkdirSync(join(root, folder), {recursive:true})
      writeFileSync(join(root, path), text)
    }
    for (const [room, child] of [['ci','checks'],['overnight','repair']]) {
      const folder = join('examples',room,'programs')
      const path = join(folder,`${child}.fab`)
      mkdirSync(join(root,folder))
      writeFileSync(join(root,path),readFileSync(join(process.env.FABSH_LAB_ROOT,path)))
    }
    let text = sources.get(room)
    if (edit !== undefined) {
      const [target, before, after] = edits[edit]
      assert.equal(room, target)
      assert.ok(text.includes(before), `Missing source for ${edit}`)
      text = text.replace(before, after)
    }
    const file = join(root, 'examples', room, `${name}.fab`)
    writeFileSync(file, text)
    const from = cwd === undefined ? root : join(root, 'examples', cwd)
    const args = [main, relative(from, file)]
    if (start !== undefined) args.push(start)
    const {status, stdout, stderr, error, signal} = spawnSync(process.execPath, args, {
      cwd:from, encoding:'utf8', env:{...process.env, FABSH_LAB_ROOT:root},
    })
    if (error) throw error
    if (signal) throw Error(`fabsh terminated by ${signal}`)
    return {status, stdout, stderr}
  } finally {
    rmSync(root, {recursive:true, force:true})
  }
}
