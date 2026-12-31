// Run only in the packed consumer. Keep each altered interpreter separate from the real one.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compareVersion } from '../../../diagnostics/score.mjs'

const caller = 'original/submissions.ts', script = 'fom.ts'
const read = file => readFileSync(`../${file}`, 'utf8')
const check = 'return io.lookupOriginal?.(request) ?? { kind: \'unknown\' }'
const original = 'io.lookupOriginal?.(request)'
const attempt = 'await checkAnswer(io, structuredClone(request))'
const cases = [
  ['original'],
  ['copy', script, original, 'io.lookupOriginal?.(structuredClone(request))'],
  ['by-name', script, check, 'return io.lookup(request)'],
  ['first-binding', script, 'io.identify(request.target[0]) === request.notebook', "io.identify('mine') === request.notebook"],
  ['wrong-book', script, original, 'io.lookupOriginal?.({ ...request, notebook: io.identify(request.target[0]) })'],
  ['new-id', script, original, 'io.lookupOriginal?.({ ...request, id: request.id + "-again" })'],
  ['leak', caller, 'entries.filter(entry => entry.actor === actor)', 'entries'],
  ['block', caller, `rows.push({ request, outcome: ${attempt} })`, `rows.push({ request, outcome: ${attempt} }); if (rows.at(-1).outcome.kind === "unknown") break`],
  ['drop-neighbor', caller, 'if (answered.size) save(entries.filter(entry => !answered.has(entry.request)))',
    'if (answered.size) save(entries.filter(entry => !rows.some(row => row.request === entry.request)))'],
  ['resend', caller, attempt, 'await io.send(request)'],
  ['late', caller, 'work.add({ actor, request })\n  const row = { request, outcome: await io.send(structuredClone(request)) }',
    'const row = { request, outcome: await io.send(structuredClone(request)) }\n  work.add({ actor, request })'],
  ['retry-lookup', script, "mode === 'waiting'", "mode !== 'fresh'"],
  ['check-twice', script, check, `await io.lookupOriginal?.(request); ${check}`],
]
for (const [name, file, before, after] of cases) {
  const dir = mkdtempSync(resolve('../../trial-'))
  try {
    cpSync(resolve('..'), dir, { recursive: true })
    if (file) {
      const source = read(file)
      assert.equal(source.split(before).length, 2, `missing or ambiguous edit: ${name}`)
      writeFileSync(`${dir}/${file}`, source.replace(before, after))
    }
    compareVersion(`${dir}/original`, { pending: 4, script: 3 }, name, !file || name === 'copy')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
