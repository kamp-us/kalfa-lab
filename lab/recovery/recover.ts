import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type Use = {
  notebook: string
  request: string
  mode: 'repeatable' | 'keyed' | 'manual'
  input: { revision: string; body: string }
}
export type Answer = { kind: 'patch'; patch: string } | { kind: 'refused'; reason: string }
export type Result = Answer | { kind: 'unknown' } | { kind: 'conflict' }

type Point = 'beforeClaim' | 'claimed' | 'beforeWork' | 'afterWork' | 'saved'
type Claim = { mode: Use['mode']; revision: string; body: string; answer?: Answer }

function save(path: string, claim: Claim) {
  const temp = `${path}.tmp`
  writeFileSync(temp, JSON.stringify(claim))
  renameSync(temp, path)
}

export function recover(
  directory: string,
  use: Use,
  provider: (input: Use['input'], key: string | undefined) => Answer,
  point: (name: Point) => void,
): Result {
  const { notebook, request, mode, input } = use
  const id = `${Buffer.from(notebook).toString('hex')}-${Buffer.from(request).toString('hex')}`
  const path = join(directory, `${id}.json`)
  const claim = { mode, revision: input.revision, body: input.body }

  if (existsSync(path)) {
    const prior: Claim = JSON.parse(readFileSync(path, 'utf8'))
    if (prior.mode !== mode || prior.revision !== claim.revision || prior.body !== claim.body) {
      return { kind: 'conflict' }
    }
    if (prior.answer) return prior.answer
    // Even a stop before work is indistinguishable from a lost manual reply.
    if (mode === 'manual') return { kind: 'unknown' }
  } else {
    point('beforeClaim')
    save(path, claim)
    point('claimed')
  }

  point('beforeWork')
  const answer = provider(input, mode === 'keyed' ? id : undefined)
  point('afterWork')
  save(path, { ...claim, answer })
  point('saved')
  return answer
}
