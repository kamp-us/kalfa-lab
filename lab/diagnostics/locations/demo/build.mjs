// Invoked from the test consumer; the bundler lives in a separate temporary directory.
import { readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

const page = readFileSync('page.html', 'utf8')
const [before, after, ...rest] = page.split('/*DEMO*/')
if (after === undefined || rest.length) throw new Error('Expected one demo script slot')

const bundle = await build({
  entryPoints: ['preview.mjs'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  write: false,
  minify: true,
  legalComments: 'inline',
})
const licenses = ['@kalfa/diagnostics/LICENSE', 'effect/LICENSE', 'effect/THIRD_PARTY_NOTICES.md']
  .map(file => readFileSync(`node_modules/${file}`, 'utf8')).join('\n').replaceAll('*/', '* /')
const script = `/*\n${licenses}\n*/\n${bundle.outputFiles[0].text}`.replace(/<\/script/gi, '<\\/script')
writeFileSync('index.html', before + script + after)
