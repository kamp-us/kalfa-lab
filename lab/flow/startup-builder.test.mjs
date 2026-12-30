import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Effect } from 'effect'
import { localPrograms, startScript } from './host.ts'
import { NeedsDecision } from './overnight.ts'

const comment = { id: 'one', revision: 'a', body: 'review', url: 'pr' }
const other = { ...comment, id: 'two', revision: 'b' }
const imports = 'from . use feedback, repair, checks'
const starts = 'feedback as pr\nrepair as repair\nchecks as verifier'
const handler = 'on @pr#commented ( -> @repair:propose -> @verifier:verify on NeedsDecision -> @pr:flag )'
const script = [imports, starts, handler].join('\n')
function job(t) {
  const dir = mkdtempSync(join(tmpdir(), 'startup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'journal')
}
function services(label, calls) {
  return {
    prepare(input) {
      calls.push([label, input])
      return input.id === 'two' ? Effect.fail(new NeedsDecision({ comment: input, reason: label })) : Effect.succeed(label)
    },
    inspect(proposal) {
      calls.push([label, proposal])
      return Effect.succeed({ verdict: 'verified', evidence: label })
    },
    observe: (kind, { target }, outcome) => calls.push([label, kind, ...target, outcome.kind]),
  }
}
const found = evidence => ({ comment, verdict: 'verified', evidence })

test('the script room supplies both implementations, not the caller or the observer', async t => {
  const calls = []
  const room = label => ({ ...localPrograms(services(label, calls)), 'review.fab': script })
  const tree = { '/': room('root'), '/a/b': room('nested'), '/caller': room('caller') }
  const observer = services('observer', calls)
  for (const [path, label] of [['/a/b/review.fab', 'nested'], ['/review.fab', 'root']]) {
    const result = await startScript(job(t), comment, observer, { tree, path, from: '/caller' })
    assert.deepEqual(result, { statuses: ['done'], findings: [found(label)], flagged: [] })
    assert.deepEqual(calls.splice(0), [[label, comment], ['observer', 'send', 'repair', 'propose', 'success'],
      [label, { comment, patch: label }], ['observer', 'send', 'verifier', 'verify', 'success']])
  }
})

// Alter one destination at a time. With identical implementations, check the actual journals too.
const names = new Map([['pr', 'Feedback'], ['__proto__', 'Feedback'], ['repair', 'Repair'],
  ['constructor', 'Repair'], ['REPAIR', 'Repair'], ['verifier', 'Checks'], ['2-other_C', 'Checks']])
function twins(calls, route) {
  const programs = localPrograms(services('work', calls))
  const source = ['// on @ignored#event', 'from . use on, repair', 'from . use 2-view, constructor', '',
    'on as pr', 'on as __proto__', 'repair as constructor', 'repair as repair', 'repair as REPAIR', '2-view as verifier',
    '2-view as 2-other_C', route.replace('-> @pr:flag', '( -> @pr:flag )')].join('\r\n').replaceAll(' ', '\t')
  const room = { 'x.fab': source, on: programs.feedback, repair: programs.repair,
    '2-view': programs.checks, constructor: programs.checks }
  return { tree: { '/here': room }, path: '/here/x.fab', from: '/here' }
}
async function play(dir, item, submission, calls, expected) {
  const opened = new Map(), notebooks = new Map(), requests = []
  const observer = services('observer', calls)
  const result = await startScript(dir, item, { ...observer, observe(kind, request, outcome) {
    requests.push(request)
    observer.observe(kind, request, outcome)
  } }, submission, (alias, journal) => {
    assert.ok(!opened.has(alias))
    opened.set(alias, journal)
    return journal
  })
  assert.deepEqual(new Set(opened.keys()), new Set(names.keys()))
  for (const [alias, name] of names) {
    const log = await opened.get(alias).read(JSON.stringify([name, 'log']), 0)
    assert.equal(log._tag, 'read')
    const rows = log.entries.map(({ record }) => JSON.parse(record).record)
    const births = rows.filter(row => row._tag === 'birth')
    assert.equal(births.length, 1)
    const { notebook } = births[0].state
    assert.equal(typeof notebook, 'string')
    notebooks.set(alias, notebook)
    const accepted = rows.filter(row => row.msg?._tag === 'call').map(row => row.msg)
    assert.deepEqual(accepted.map(msg => msg.operation), expected.get(alias) ?? [], alias)
    for (const request of requests.filter(req => req.target[0] === alias)) {
      assert.equal(request.notebook, notebook)
      assert.ok(accepted.some(msg => msg.id === request.id && msg.operation === request.target[1]))
    }
  }
  assert.equal(new Set(notebooks.values()).size, names.size)
  return { result, notebooks }
}

test('unused starts have their own stable births; reopening keeps both answers without more work', async t => {
  const dir = job(t), calls = [], expected = new Map()
  const submission = twins(calls, handler.replace('@pr:flag', '@__proto__:flag'))
  const { notebooks, result } = await play(dir, undefined, submission, calls, expected)
  assert.deepEqual(result, { statuses: [], findings: [], flagged: [] })
  assert.deepEqual(calls, [])
  expected.set('pr', ['receive']).set('repair', ['propose']).set('verifier', ['verify'])
  const first = { statuses: ['done'], findings: [found('work')], flagged: [] }
  assert.deepEqual(await play(dir, comment, submission, calls, expected), { notebooks, result: first })
  expected.set('pr', ['receive', 'receive']).set('repair', ['propose', 'propose']).set('__proto__', ['flag'])
  const both = { ...first, statuses: ['done', 'done'], flagged: [{ _tag: 'NeedsDecision', comment: other, reason: 'work' }] }
  assert.deepEqual(await play(dir, other, submission, calls, expected), { notebooks, result: both })
  assert.deepEqual(calls.slice(-3), [['work', other], ['observer', 'send', 'repair', 'propose', 'failure'],
    ['observer', 'send', '__proto__', 'flag', 'success']])
  calls.length = 0
  assert.deepEqual(await play(dir, undefined, submission, calls, expected), { notebooks, result: both })
  assert.deepEqual(calls, [])
})

test('each success path endpoint can move to a different start of the same Program', async t => {
  for (const [source, worker, verifier] of [['pr', 'repair', 'verifier'],
    ['__proto__', 'repair', 'verifier'], ['pr', 'constructor', 'verifier'], ['pr', 'repair', '2-other_C']]) {
    const calls = []
    const route = `on @${source}#commented ( -> @${worker}:propose -> @${verifier}:verify on NeedsDecision -> @pr:flag )`
    const expected = new Map([[source, ['receive']], [worker, ['propose']], [verifier, ['verify']]])
    const { result } = await play(job(t), comment, twins(calls, route), calls, expected)
    assert.deepEqual(result, { statuses: ['done'], findings: [found('work')], flagged: [] })
    assert.deepEqual(calls, [['work', comment], ['observer', 'send', worker, 'propose', 'success'],
      ['work', { comment, patch: 'work' }], ['observer', 'send', verifier, 'verify', 'success']])
  }
})

function refuse(t, cases) {
  // A broken host may start work. Let it finish before deleting its journals.
  let unexpected
  t.after(async () => { await unexpected })
  const calls = [], observer = services('observer', calls), programs = localPrograms(observer)
  const room = { ...programs, 'x.fab': script }
  for (const tree of cases(room)) {
    const directory = job(t)
    const submission = { tree, from: '/caller', path: '/work/x.fab' }
    assert.throws(() => unexpected = startScript(directory, comment, observer, submission, (alias, store) => {
      calls.push(alias)
      return store
    }), error => Error.isError(error) && Object.getPrototypeOf(error) === Error.prototype, tree['/work']['x.fab'])
    assert.deepEqual(calls, [])
    assert.equal(existsSync(directory), false)
  }
}
const drafts = texts => room => texts.map(text => ({ '/work': { ...room, 'x.fab': text, extra: room.feedback } }))

test('only own, exact local entries count, with the right native declaration', t => {
  refuse(t, room => {
    const { checks, ...rest } = room
    const { 'x.fab': text, ...natives } = room
    return [Object.create({ '/work': room }), { '/work': Object.assign(Object.create({ 'x.fab': text }), natives) },
      { '/work': Object.assign(Object.create({ checks }), rest) }, { '/work': { ...rest, 'checks.fab': checks }, '/caller': room },
      ...['text', {}, room.repair].map(checks => ({ '/work': { ...rest, checks } }))]
  })
})

test('every setup statement must be a local import or an explicit, argument-free start, in order', t => {
  refuse(t, drafts([
    script.replace('from .', 'from /work'), script.replace(imports, `${imports} // hidden`), `ps\n${script}`,
    `from . use repair\n${script}`, script.replace(', checks', ''), script.replace(handler, `repair as repair\n${handler}`),
    script.replace('repair as repair', 'repair'), script.replace('repair as', 'repair --arg 1 as'),
    script.replace('repair as', 'repair with { feed: @pr } as'), script.replace(handler, `from . use extra\n${handler}`),
    script.replace('as verifier', 'as .'), `from . use missing\n${script}`, script.replace('repair as', '$repair as'),
  ]))
})

test('resolve one complete, typed handler before creating any storage', t => {
  refuse(t, drafts([
    script.replace('@verifier', '@checks'), script.replace('@verifier:verify', '@pr:receive'),
    script.replace('on NeedsDecision -> @pr:flag', ''), script.replace('NeedsDecision', 'Other'),
    `${script}\n${handler}`, `${script}\ntrailing`,
  ]))
})
