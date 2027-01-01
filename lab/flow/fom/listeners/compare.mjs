// Each suite imports one implementation in a fresh process. Leave its sources alone.
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compareVersion } from '../../../diagnostics/score.mjs'
import { variants } from './variants.mjs'

const dir = mkdtempSync(resolve('../listener-trial-'))
try {
  for (const name of ['builder', 'blind']) copyFileSync(`${name}.test.mjs`, `${dir}/${name}.test.mjs`)
  writeFileSync(`${dir}/listeners.mjs`, `
    import * as original from '../listeners/listeners.mjs'
    import { variants } from '../listeners/variants.mjs'
    const key = process.env.DIAGNOSTIC_VARIANT
    export const { connect, close, eligible } = key === 'original' ? original : variants[key](original)
  `)
  for (const key of ['original', ...Object.keys(variants)]) {
    compareVersion(dir, { builder: 4, blind: 4 }, key, ['original', 'validAlternative', 'detached'].includes(key))
  }
} finally { rmSync(dir, { recursive: true, force: true }) }
