import { readFileSync } from 'node:fs'
import { guides as drafts } from '../eval/prompts.mjs'
import { controls } from './calibrate.ts'
import { grader } from './grade.ts'

export const id = 'notes'
export const task = readFileSync(new URL('task.md', import.meta.url), 'utf8').trim()
export const grade = await grader(controls)
export const guides = drafts.map(g => ({ ...g, revision: 'notes/1', wording: ({
  'claude-fable-5-2': 'The six-action limit keeps submitted tests comparable. Consider alternatives before choosing one.',
  'gpt-6.3-astra': 'Choose your own approach. Verify the last expected result by tracing your chosen actions under the stated rules.',
})[g.for.model] ?? g.wording }))

// Neither script receives a private witness, even in rehearsal.
export const responses = [
  { steps: [['save', 'paper'], ['search', 'ap']], expect: [{ id: 7, text: 'paper' }] },
  { steps: [['save', ' '], ['reopen'], ['active']], expect: [] },
]
export const hit = mark => mark.caught.length > 0
export const expected = ['miss', 'miss']
