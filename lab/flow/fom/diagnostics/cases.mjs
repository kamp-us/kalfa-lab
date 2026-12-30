import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../overnight.fab', import.meta.url), 'utf8')
const absent = source.replace('reason: .reason', 'reason: $proposal.patch')
const refused = absent.replace('           -> @verifier:verify',
  '  $proposal -> { patch: $proposal.patch, comment: .comment } -> @verifier:verify')

export const cases = { absent, refused }
