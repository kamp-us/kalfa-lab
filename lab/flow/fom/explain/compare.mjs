// The focused runner always works in a disposable, source-free consumer.
import { renameSync, writeFileSync, rmSync } from 'node:fs'
import { compareVersion } from '../../../diagnostics/score.mjs'
import { variants } from './variants.mjs'

renameSync('record.ts', 'actual.ts')
try {
  writeFileSync('record.ts', `
    import { inspect as read } from './actual.ts'
    import { variants } from './variants.mjs'
    export { record } from './actual.ts'
    export function inspect(...args) {
      const view = read(...args)
      const key = process.env.DIAGNOSTIC_VARIANT
      return key === 'original' ? view : variants[key](view)
    }
  `, { flag: 'wx' })
  for (const name of ['original', ...Object.keys(variants)]) {
    compareVersion('.', { builder: 5, blind: 3 }, name, name === 'original' || name === 'copy')
  }
} finally {
  rmSync('record.ts', { force: true })
  renameSync('actual.ts', 'record.ts')
}
