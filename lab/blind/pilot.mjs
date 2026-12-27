// Replay the proposal, not a launch command. Load only two reviewed pure modules.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { guides, variants } from '../eval/prompts.mjs'

const digest = value => createHash('sha256').update(value).digest('hex')
async function reviewed(path, fingerprint) {
  const url = pathToFileURL(resolve(path))
  assert.equal(digest(readFileSync(url)), fingerprint, 'Different source; review before repeating')
  return import(url)
}
assert.equal(process.argv.length, 4, 'Usage: node lab/blind/pilot.mjs Squad.ts models.ts')
const { prompt } = await reviewed(process.argv[2], '6e9d0363bf8829b94ea7459b8f0f0ded9b91977ac072fc1cb84a3332efb0bb6b')
const { isModel } = await reviewed(process.argv[3], '6b979e849f1a2bc31a8a025ece0a29ca5afb6c81505380eb8902dcfd321abfa3')
const task = readFileSync(new URL('task.md', import.meta.url), 'utf8').trim()
const to = { harness: 'claude', profile: 'max', model: 'claude-opus-5-6' }
const practice = guides.find(g => g.for.model === to.model)
assert(practice)
assert.throws(() => prompt(task, to, variants(practice)[2]), /No guide/)

// Proposed adaptation for this specific target. It has no live approval.
const guide = { ...practice, for: to, revision: 'notes-opus-proposal/1' }
assert.equal(digest(JSON.stringify(guide)), '6bd3440b16e62d6f8a2c5ebf5dc4843a54b6c013283e160f2677421d026e0a79',
  'Target or guide changed')
const versions = variants(guide)
assert.throws(() => prompt(task, { ...to, model: 'opus' }, versions[2]), /No guide/)
const rehearsedText = {
  ordinary: '514d02150492cd07ac99bd4303dceed70b096209ee8f25830ff54db14efa02e6',
  shared: 'eb3a2515bf1f2b83afb2ab47371ca4b3250fc1e5c8a1130059bfc6cad76a3f05',
  adapted: '572952e807ab4fdbfaf784bd807fa9811f08aee02bcd8fcae02bbaf90552beac',
}
const turns = [...versions, ...versions.toReversed()]
assert.deepEqual(turns.map(v => v.kind), ['ordinary', 'shared', 'adapted', 'adapted', 'shared', 'ordinary'])
for (const version of turns) {
  const text = prompt(task, to, version)
  assert.equal(digest(text), rehearsedText[version.kind], 'Study prompt changed')
  console.log(version.kind, Buffer.byteLength(text), 'bytes')
}
// This is a regression for the observed incompatibility, never a readiness signal.
assert.equal(isModel('opus'), true)
assert.equal(isModel(to.model), false)
console.log('BLOCKED: installed selector accepts opus, not the proposed release. No delivery attempted.')
