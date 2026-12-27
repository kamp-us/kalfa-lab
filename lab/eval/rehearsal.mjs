import { silent } from './calibrate.ts'
export { grade } from './grade.ts'
export { task, guides } from './prompts.mjs'

export const id = 'save'
export const responses = [silent, { ...silent, events: true }]
export const hit = mark => mark.caught.includes('gated')
export const expected = [undefined, 'miss']
