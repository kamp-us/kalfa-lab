import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compareVersion } from '../diagnostics/score.mjs'
import { variants } from './variants.mjs'

const dir = mkdtempSync(resolve('../inbox-check-'))
try {
  for (const suite of ['builder', 'blind']) copyFileSync(`${suite}.test.mjs`, `${dir}/${suite}.test.mjs`)
  writeFileSync(`${dir}/inbox.mjs`, `
    import { openInbox as actual } from '../inbox/inbox.mjs'
    import { variants } from '../inbox/variants.mjs'
    const key = process.env.DIAGNOSTIC_VARIANT
    export const openInbox = key === 'original' ? actual : variants[key](actual)
  `)
  for (const key of ['original', ...Object.keys(variants)]) {
    compareVersion(dir, { builder: 4, blind: 4 }, key, key === 'original' || key === 'copy')
  }
} finally { rmSync(dir, { recursive: true, force: true }) }
