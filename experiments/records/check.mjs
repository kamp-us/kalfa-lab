import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { NodeServices } from '@effect/platform-node'
import { Effect, Option } from 'effect'
import { Records } from '@kalfa/records/Records'

const source = process.argv[2] === 'source'
const repo = resolve('sample')
const read = path => readFileSync(join(repo, path), 'utf8')
const write = (path, text) => writeFileSync(join(repo, path), text)
const folders = ['lab/save/answers', 'lab/save/.answers']
for (const folder of ['.kalfa', 'prompts', 'reports', ...folders]) {
  mkdirSync(join(repo, folder), { recursive: true })
}
write('.kalfa/kalfa.toml', ['lab', 'prompts', 'reports'].map(name => `
[[records.kinds]]
name = "${name}"
path = "${name}/"
prompt = "List ${name} for the evaluator, not for the worker."
`).join('\n'))
const key = folder => `${folder}/control.md`
const keys = folders.map(key)
const marker = '# Private grading example\n\ncanary-4892\n'
for (const path of keys) write(path, marker)
const prompt = 'prompts/save.md'
const report = 'reports/save-1.md'
const first = '# Review Save\n\nCheck that each caller receives its own note.\n'
write(prompt, first)
write(report, '# Save review: 1 of 1 (synthetic)\n\nNot a model result.\n')

const run = fn => Effect.runPromise(Effect.flatMap(Records, fn).pipe(
  Effect.provide(Records.layer({ version: '0.1.1', repo, here: repo })),
  Effect.provide(NodeServices.layer),
))
const list = name => run(r => Effect.map(r.list(name), rows =>
  rows.map(row => [row.path, Option.getOrNull(row.summary)])))
const search = async word => {
  const { Wording } = await import('@kalfa/records/Search')
  return (await run(r => r.search([Wording.make(word)], []))).flatMap(group => group.hits.map(hit => hit.path))
}
assert.equal(await run(r => Effect.succeed(typeof r.search)), source ? 'function' : 'undefined')
// Change one rule at a time. Leaving the other key visible catches over-filtering.
for (const ignored of [[], [folders[0]], folders, [folders[1]], []]) {
  write('.gitignore', ignored.map(f => `${f}/\n`).join(''))
  for (const path of keys) assert.equal(read(path), marker)
  const notes = await list('lab')
  const listed = notes.filter(([path]) => keys.includes(path))
  const found = source ? (await search('canary-4892')).sort() : undefined
  console.log(process.argv[2], { ignored, listed, found })
  const visible = folders.filter(f => !source || !ignored.includes(f)).map(key).sort()
  assert.deepEqual(listed.sort(), visible.map(path => [path, 'Private grading example']))
  if (source) assert.deepEqual(found, visible)
  const publicNotes = notes.filter(([path]) => !keys.includes(path))
  assert.deepEqual(publicNotes.map(([path]) => path), [
    'lab/find/README.md', 'lab/find/prediction.md', 'lab/save/results.md', 'lab/save/round-1.md',
  ])
  assert.equal(publicNotes[0][1], 'When did login disappear?')
  assert.equal(publicNotes[0][1], publicNotes[1][1])
}
if (source) {
  assert.deepEqual(await search('24/24'), []) // the table has counts, not this exact wording
  // First prediction failed: the report says 'false `saved` event'.
  assert.deepEqual(await search('false event'), [])
  assert.deepEqual(await search('false `saved` event'), ['lab/find/README.md'])
  console.log('Search: false event missed; literal Markdown found the Find report.')
} else {
  await assert.rejects(import('@kalfa/records/Search'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
  console.log('No Search export; both keys listed even with ignore rules.')
}

// Only the evaluator holds the old input. This tiny comparison covers prompt text alone.
const catalog = () => Promise.all([list('prompts'), list('reports')])
const before = await catalog()
assert.deepEqual(before, [[[prompt, 'Review Save']], [[report, 'Save review: 1 of 1 (synthetic)']]])
const previous = read(prompt)
const reportText = read(report)
const stillApplies = () => read(prompt) === previous
assert(stillApplies())
write(prompt, first.replace('each caller receives its own note', 'the list contains both notes'))
assert.deepEqual(await catalog(), before)
assert.equal(read(report), reportText)
assert(!stillApplies())
console.log('Same two listings, changed prompt. Old score still visible, not reusable.')

// Select one explicit task, not the entire catalog or its surrounding files.
mkdirSync('worker')
writeFileSync('worker/task.md', read(prompt))
assert.deepEqual(readdirSync('worker'), ['task.md'])
assert.equal(readFileSync('worker/task.md', 'utf8'), read(prompt))
assert(!read('prompts/save.md').includes('canary-4892'))
console.log('Task copy: one file, no key. This checks packaging, not isolation.')
