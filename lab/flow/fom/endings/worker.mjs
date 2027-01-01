import { readFileSync } from 'node:fs'
import { batch } from './subject.mjs'

const { dir, source, steps } = JSON.parse(readFileSync(0, 'utf8'))
await batch(dir, source, steps)
