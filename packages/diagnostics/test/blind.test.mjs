import test from 'node:test'
import assert from 'node:assert/strict'
import { Cause, Effect, Exit, Option, Redacted, Schema } from 'effect'
import * as D from '@kalfa/diagnostics/Diagnostic'
import * as S from '@kalfa/diagnostics/Diagnostics'
import * as T from '@kalfa/diagnostics/TestDiagnostics'
import * as H from '@kalfa/diagnostics/Hidden'

const codes = ['fabsh/unknown-name', 'fabsh/unavailable-value']
const declared = codes.map(code => D.make(code, { explain: 'Check the source.' }))
const repo = { _tag: 'repo', path: 'overnight.fab', line: 11 }
const base = { message: 'Unknown name $proposal', location: repo, hint: 'Use .reason' }
const fields = { ...base, severity: 'error' }
const home = { _tag: 'home', path: '~/notes', line: 2, column: 3 }
const env = { _tag: 'environment', name: '_NAME2' }
const flag = { _tag: 'flag', name: '--port' }
class Problem extends Error {
  constructor(index) { super(base.message); this.index = index }
  get diagnostic() { return D.carry(declared[this.index], structuredClone(base)) }
}

test('declaration boundaries and direct carriers only', () => {
  for (const code of ['missing', 'bad/Name', 'bad_root/name', 'bad//name', 'bad/name/more'])
    assert.throws(() => D.make(code, { explain: 'Check.' }), code)
  assert.throws(() => D.make(codes[0], { explain: ' \t' }))
  const fake = Object.assign(new Error(), { diagnostic: { declared: declared[0], fields } })
  for (const value of [fake, new Error('wrapper', { cause: new Problem(0) }), null])
    assert.ok(Option.isNone(D.fromError(value)))
})

test('location rendering', () => {
  for (const [location, text] of [[repo, 'overnight.fab:11'], [home, '~/notes:2:3'],
    [env, 'environment variable _NAME2'], [flag, 'flag --port'], [{ _tag: 'flag', name: '-x' }, 'flag -x'],
    [{ _tag: 'home', path: '$CACHE/file' }, '$CACHE/file'], [{ _tag: 'repo', path: '.' }, '.']])
    assert.equal(D.formatLocation(location), text)
})

const warning = { ...fields, severity: 'warning', message: 'Check input', hint: 'Try again' }
const rows = [[0, fields], [1, { ...warning, location: home }], [1, fields],
  [0, { ...fields, location: env }], [1, { ...warning, location: flag }], [1, { ...warning, location: flag }]]
const at = location => ({ location })
const invalid = [{ severity: 'info' }, { message: '  ' }, { hint: '\t' },
  at({ ...repo, path: '/etc/file' }), at({ ...home, path: '/etc/file' }), at({ ...repo, path: '' }),
  at({ ...repo, line: 0 }), at({ ...repo, line: 1.5 }), at({ ...repo, column: 0 }),
  at({ _tag: 'repo', path: '.', column: 2 }), at({ ...home, path: 'relative' }),
  at({ ...env, name: '2NAME' }), at({ ...env, line: 1 }), at({ ...flag, name: 'port' }),
  at({ ...flag, column: 1 }), at({ ...flag, line: 1 }), at({ _tag: 'other', path: 'file' })]

// Six valid submissions per observer, seventeen invalid to the spy and one to the collector.
for (const collect of [false, true]) test(collect ? 'isolated collector' : 'service delivery', async () => {
  const calls = [], delivered = [], expected = []
  const spy = { report(d) {
    calls.push(d)
    return Effect.sync(() => { delivered.push(d) })
  } }
  const check = Effect.gen(function* () {
    if (collect) assert.deepEqual(yield* T.reported, expected)
    else { assert.deepEqual(calls, expected); assert.deepEqual(delivered, expected) }
  })
  const program = Effect.gen(function* () {
    yield* check
    for (const [index, input] of rows) {
      let args = { declared: declared[index], fields: structuredClone(input) }
      if (input.location._tag === 'repo') {
        const found = D.fromError(new Problem(index))
        assert.ok(Option.isSome(found))
        args = found.value
        assert.deepEqual(args.fields, fields)
      }
      const result = yield* Effect.exit(S.report(args.declared, args.fields))
      assert.ok(Exit.isSuccess(result))
      expected.push({ code: codes[index], ...input })
      yield* check
    }
    for (const bad of collect ? invalid.slice(0, 1) : invalid) {
      const result = yield* Effect.exit(S.report(declared[0], structuredClone({ ...fields, ...bad })))
      assert.ok(Exit.isFailure(result) && Cause.hasDies(result.cause), JSON.stringify(bad))
      yield* check
    }
  })
  await Effect.runPromise(collect ? Effect.provide(program, T.layer) : Effect.provideService(program, S.Diagnostics, spy))
  if (collect) assert.deepEqual(await Effect.runPromise(Effect.provide(T.reported, T.layer)), [])
})

test('in-process retention and irreversible JSON redaction', () => {
  const secret = { detail: 'private context' }, hidden = Redacted.make(secret)
  const json = Schema.toCodecJson(H.Cause)
  assert.equal(H.placeholder, '<redacted>')
  for (const transform of [Schema.decodeUnknownSync, Schema.encodeSync]) {
    const local = transform(H.Cause)(hidden)
    assert.ok(Redacted.isRedacted(local))
    assert.deepEqual(Redacted.value(local), secret)
  }
  assert.equal(Schema.encodeSync(json)(hidden), '<redacted>')
  const decoded = Schema.decodeUnknownSync(json)('<redacted>')
  assert.ok(Redacted.isRedacted(decoded))
  assert.equal(Redacted.value(decoded), undefined)
})
