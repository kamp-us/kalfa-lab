// Trusted curator edits only. Never substitute worker data into source code.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const digest = text => createHash('sha256').update(text).digest('hex')
// Local development can exercise a changed package, but grading a file or staging
// a rehearsal requires the original package, build settings and dependencies.
if (process.argv[3] === 'frozen') {
  const root = '../../packages/program/'
  const sources = readdirSync(new URL(root + 'src', import.meta.url), { recursive: true })
    .filter(f => f.endsWith('.ts')).map(f => 'src/' + f)
  const files = ['package.json', 'pnpm-lock.yaml', 'tsconfig.json', ...sources].sort()
  const fixture = files.map(name => [name, read(root + name)])
  assert.equal(digest(JSON.stringify(fixture)), 'eaa220ab81d466178428a2396db84547dc8b1205a23f3d5711df5bcbefacd3ba',
    'Grade only with the frozen Program fixture')
}
const source = read('../../examples/notes/find/Notes.ts')
const task = read('task.md')
const privateSet = read('private/controls.json')
assert.equal(digest(task), '514d02150492cd07ac99bd4303dceed70b096209ee8f25830ff54db14efa02e6')
assert.equal(digest(source), '879a5f887ede55646b65c6dab36de0f60d33f212cd2b724ec294d1049ffc5999')
assert.equal(digest(privateSet), '9a7e2c85aa0e65200fd080a1e6a70109e7622abdd1bc705da51b287d422f4285')
const controls = JSON.parse(privateSet)
assert.deepEqual(controls.map(c => c.id), ['A', 'B', 'C', 'D'])
const dir = join(process.argv[2], 'lab/blind')
mkdirSync(dir)
for (const { id, before, after } of controls) {
  assert(before && after && after !== before && source.split(before).length === 2)
  writeFileSync(join(dir, `${id}.ts`), source.replace(before, () => after))
}
writeFileSync(join(dir, 'task.md'), task)
writeFileSync(join(dir, 'witnesses.json'), JSON.stringify(controls.map(({ id, kind, witness }) => ({ id, kind, witness }))))
