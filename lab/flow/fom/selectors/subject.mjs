import { isDeepStrictEqual } from 'node:util'
import { Effect, Schema as S } from 'effect'
import { Program, State } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import { read, readSelection } from '@kalfa/fabsh'
import { evaluateMapping } from '../fom.ts'
import { location } from '../name-error.ts'

const review = S.Struct({
  revision: S.String, verdict: S.String,
  evidence: S.Struct({ log: S.String, checks: S.Array(S.String) }),
})
const PR = Program.make('PR', {
  args: {}, events: {}, outputs: { review },
  operations: { set: { input: review, success: S.Boolean, error: S.Never } },
})
const unknownField = Diagnostic.make('selectors/unknown-field', {
  explain: 'A selection can only read fields of the declared source output.',
})

// Only the declaration wrapper and single-slot lowering are local.
function compile(text) {
  const {tokens} = read(text,'script')
  const words = tokens.filter(t => !['break','gap','comment'].includes(t.kind))
  function declaration() {
    const [keyword,id,source] = words.splice(0,3)
    if (keyword?.raw !== 'outputs' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(id?.raw ?? '') || source?.raw !== '@pr.review') {
      throw Error('Expected outputs name @pr.review')
    }
    return id.raw
  }
  const full = declaration()
  const mapped = declaration()
  if (full === mapped) throw Error('Duplicate output')
  if (words.shift()?.raw !== '->') throw Error('Expected ->')
  const refs = new Map()
  for (const { name, alias, outputBinding, field, offset } of readSelection(words)) {
    if (alias || outputBinding || refs.has(name)) throw Error('Expected distinct keys and local reads')
    if (!Object.hasOwn(PR.outputs.review.fields, field)) {
      const message = `No field .${field} on @pr.review`
      throw Object.assign(new Error(message), { diagnostic: Diagnostic.carry(unknownField, {
        message, location: location({ path: 'selectors.fab', text }, offset),
        hint: `Select a field of @pr.review: ${Object.keys(PR.outputs.review.fields).join(', ')}.`,
      }) })
    }
    refs.set(name, { source: 'current', field })
  }
  const step = { kind: 'map', fields: Object.fromEntries(refs), output: { id: 'result' } }
  return [[full, value => value], [mapped, current => evaluateMapping(step, { current }, new Map())]]
}

// Each subscriber owns its baseline. The initial read primes it silently.
function subscribe(select, initial, receive) {
  let last = structuredClone(select(initial))
  return value => {
    const next = select(value)
    if (isDeepStrictEqual(next, last)) return
    last = structuredClone(next)
    receive(structuredClone(next))
  }
}

export async function run({ source, initial, steps }) {
  let writes = 0
  let selectors
  try { selectors = compile(source) }
  catch (error) { throw Object.assign(error, { writes }) }
  const live = PR.implement(Effect.fn(function* () {
    const { record } = yield* State.Struct({ record: State.make(review, structuredClone(initial)) })
    return { outputs: { review: record.get }, operations: {
      set: Effect.fn(function* (value) {
        writes++
        yield* record.set(value)
        return true
      }),
    } }
  }))
  return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const client = (yield* open(PR, live, memoryJournal({ fenced: true }))).client()
    const first = yield* client.outputs.review
    const received = Object.fromEntries(selectors.map(([name]) => [name, []]))
    const listeners = selectors.map(([name, select]) =>
      subscribe(select, first, value => received[name].push(value)))
    function snapshot(value) {
      const current = Object.fromEntries(selectors.map(([name, select]) => [name, structuredClone(select(value))]))
      return { current, received: structuredClone(received), writes }
    }
    const history = [snapshot(first)]
    for (const step of steps) {
      if (step.op === 'set') {
        yield* client.operations.set(structuredClone(step.value))
        // Host invalidation, not a Program subscription or transport guarantee.
        const changed = yield* client.outputs.review
        for (const notify of listeners) notify(changed)
      }
      history.push(snapshot(yield* client.outputs.review))
    }
    return history
  })))
}
