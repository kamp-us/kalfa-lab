import { compareVersion } from '../../../diagnostics/score.mjs'
import { variants } from './variants.mjs'

for (const key of ['original', ...Object.keys(variants)]) {
  compareVersion(import.meta.dirname, { builder: 4, blind: 4 }, key, key === 'original' || key === 'copy')
}
