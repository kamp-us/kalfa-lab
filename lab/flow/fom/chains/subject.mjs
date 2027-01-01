import { compile as check, run as execute } from '../fom.ts'
import { variants } from './variants.mjs'

const name = process.env.DIAGNOSTIC_VARIANT ?? 'original'
const original = { compile: check, run: execute }
export const { compile, run } = name === 'original' ? original : variants[name](original)
