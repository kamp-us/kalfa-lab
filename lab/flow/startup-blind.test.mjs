import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Effect } from 'effect'
import { localPrograms, startScript } from './host.ts'
import { NeedsDecision } from './overnight.ts'

const imports = 'from . use feedback, repair, checks'
const starts = 'feedback as pr\nrepair as repair\nchecks as verifier'
const route = `on @pr#commented (
  -> @repair:propose
  -> @verifier:verify

  on NeedsDecision -> @pr:flag
)`
const script = [imports, starts, route].join('\n\n')
const file = 'overnight.fab'
const comment = { id: 'a', url: 'https://example.org/a', body: 'fix', revision: 'r1' }
const question = { id: 'b', url: 'https://example.org/b', body: 'ask', revision: 'r2' }
const reason = 'choose a policy'
const decision = { _tag: 'NeedsDecision', comment: question, reason }

// A journal may expose a tagged error instance or its decoded data.
function output({ flagged, ...rest }) {
  assert.ok(Array.isArray(flagged))
  return { ...rest, flagged: flagged.map(({ _tag, comment, reason }) => ({ _tag, comment, reason })) }
}

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'blind-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function services(name, trace) {
  return {
    prepare(item) {
      trace.push([name, 'prepare', item])
      return item.id === question.id
        ? Effect.fail(new NeedsDecision({ comment: item, reason }))
        : Effect.succeed(`patch by ${name}`)
    },
    inspect(input) {
      trace.push([name, 'inspect', input])
      return Effect.succeed({ verdict: 'blocked', evidence: `checked by ${name}` })
    },
    observe(kind, request, outcome) {
      trace.push([name, kind, request.target, outcome.kind])
    },
  }
}

test('dot binds both implementations to the nested script room, not its caller or host', async t => {
  const trace = []
  const decoy = { ...localPrograms(services('other', trace)), 'run.fab': script }
  const tree = {
    '/work': decoy, '/caller': decoy,
    '/work/sub': {
      ...localPrograms(services('local', trace)),
      checks: localPrograms(services('review', trace)).checks,
      'run.fab': script, [file]: 'invalid',
    },
  }
  assert.deepEqual(trace, [])
  const result = await startScript(directory(t), comment, services('host', trace), {
    tree, path: '/work/sub/run.fab', from: '/caller',
  })
  assert.deepEqual(result, {
    statuses: ['done'], flagged: [],
    findings: [{ comment, verdict: 'blocked', evidence: 'checked by review' }],
  })
  assert.deepEqual(trace, [
    ['local', 'prepare', comment], ['host', 'send', ['repair', 'propose'], 'success'],
    ['review', 'inspect', { comment, patch: 'patch by local' }],
    ['host', 'send', ['verifier', 'verify'], 'success'],
  ])
})

test('root scripts can explicitly bind names also found on Object.prototype', async t => {
  const io = services('root', [])
  const { feedback, repair, checks } = localPrograms(io)
  const text = script.replaceAll('feedback', 'constructor').replace(/\bpr\b/g, 'toString')
  const tree = { '/': { [file]: text, constructor: feedback, repair, checks }, '/caller': {} }
  const result = await startScript(directory(t), question, io, { tree, path: `/${file}`, from: '/caller' })
  assert.deepEqual(output(result), { statuses: ['done'], findings: [], flagged: [decision] })
})

// The three main aliases deliberately permute import names. Each role also has a decoy start.
const multiple = `// local tools
from . use patch-bot, unused_2
from\t.\tuse inbox
from . use tests_3

inbox as pr
patch-bot as repair
tests_3 as verifier
  // real destinations
inbox\tas\tpatch-bot
patch-bot as tests_3
tests_3 as inbox
inbox as out-2

on @patch-bot#commented (
  -> @tests_3:propose
  -> @inbox:verify
  on NeedsDecision (
    -> @out-2:flag
  )
)
`.replaceAll('\n', '\r\n')
const roles = {
  pr: 'Feedback', repair: 'Repair', verifier: 'Checks',
  'patch-bot': 'Feedback', tests_3: 'Repair', inbox: 'Checks', 'out-2': 'Feedback',
}

function job(t, trace) {
  const dir = directory(t)
  const io = services('job', trace)
  const { feedback, repair, checks } = localPrograms(io)
  const room = { [file]: multiple, inbox: feedback, 'patch-bot': repair, tests_3: checks, unused_2: repair }
  const source = { tree: { '/work': room, '/caller': {} }, path: `/work/${file}`, from: '/caller' }
  return async item => {
    const journals = new Map()
    const result = await startScript(dir, item, io, source, (alias, journal) => {
      assert.ok(!journals.has(alias), `wrapped twice: ${alias}`)
      journals.set(alias, journal)
      return journal
    })
    assert.deepEqual([...journals.keys()].sort(), Object.keys(roles).sort())
    const notebooks = {}, calls = {}
    for (const [alias, name] of Object.entries(roles)) {
      const log = await journals.get(alias).read(JSON.stringify([name, 'log']), 0)
      assert.equal(log._tag, 'read')
      const records = log.entries.map(entry => JSON.parse(entry.record).record)
      const births = records.filter(r => r._tag === 'birth')
      assert.equal(births.length, 1, alias)
      notebooks[alias] = births[0].state.notebook
      assert.equal(typeof notebooks[alias], 'string')
      calls[alias] = records.filter(r => r._tag === 'message' && r.msg._tag === 'call')
        .map(r => [r.msg.operation, r.msg.id])
    }
    assert.equal(new Set(Object.values(notebooks)).size, journals.size)
    return { result: output(result), notebooks, calls }
  }
}

test('fresh opens start every explicit instance but never start an unused import', async t => {
  const trace = []
  const { result, calls } = await job(t, trace)(undefined)
  assert.deepEqual(result, { statuses: [], findings: [], flagged: [] })
  assert.deepEqual(Object.values(calls).flat(), [])
  assert.deepEqual(trace, [])
})

test('completed calls stay on their own aliases across comments and an empty reopen', async t => {
  const trace = []
  const open = job(t, trace)
  const first = await open(comment)
  const findings = [{ comment, verdict: 'blocked', evidence: 'checked by job' }]
  assert.deepEqual(first.result, { statuses: ['done'], findings, flagged: [] })
  const second = await open(question)
  assert.deepEqual(second.result, { statuses: ['done', 'done'], findings, flagged: [decision] })
  assert.deepEqual(second.notebooks, first.notebooks)
  const operations = Object.fromEntries(Object.entries(second.calls).map(([alias, calls]) =>
    [alias, calls.map(([operation]) => operation)]))
  assert.deepEqual(operations, {
    pr: [], repair: [], verifier: [], 'patch-bot': ['receive', 'receive'],
    tests_3: ['propose', 'propose'], inbox: ['verify'], 'out-2': ['flag'],
  })
  assert.deepEqual(await open(undefined), second)
  assert.deepEqual(trace, [
    ['job', 'prepare', comment], ['job', 'send', ['tests_3', 'propose'], 'success'],
    ['job', 'inspect', { comment, patch: 'patch by job' }], ['job', 'send', ['inbox', 'verify'], 'success'],
    ['job', 'prepare', question], ['job', 'send', ['tests_3', 'propose'], 'failure'],
    ['job', 'send', ['out-2', 'flag'], 'success'],
  ])
})

function invalid(t) {
  let unexpected
  t.after(async () => { await unexpected })
  const parent = directory(t)
  const trace = []
  const io = services('invalid', trace)
  const programs = localPrograms(io)
  const complete = { [file]: script, ...programs }
  return (label, text, makeTree = room => ({ '/work': room })) => {
    const tree = makeTree({ ...complete, [file]: text })
    tree['/caller'] = complete
    const source = { tree, path: `/work/${file}`, from: '/caller' }
    assert.throws(() => unexpected = startScript(join(parent, 'job'), comment, io, source, (alias, journal) => {
      trace.push(['wrap', alias])
      return journal
    }), e => e instanceof Error && Object.getPrototypeOf(e) === Error.prototype, label)
    assert.deepEqual(trace, [], label)
    assert.deepEqual(readdirSync(parent), [], label)
  }
}

test('only exact own room, script and native entries resolve, even for unused imports', t => {
  const reject = invalid(t)
  reject('inherited room', script, room => Object.create({ '/work': room }))
  for (const key of [file, 'repair']) {
    reject(`inherited ${key}`, script, room => {
      const value = room[key]
      delete room[key]
      return { '/work': Object.assign(Object.create({ [key]: value }), room) }
    })
  }
  reject('caller only', script, ({ repair, ...room }) => ({ '/work': room }))
  reject('extension fallback', script, ({ repair, ...room }) => ({
    '/work': { ...room, 'repair.fab': repair, 'repair.ts': repair, 'repair.js': repair },
  }))
  reject('text instead of program', script, room => ({ '/work': { ...room, repair: script } }))
  reject('unused missing entry', `from . use absent\n${script}`)
})

test('imports and starts must establish unambiguous explicit bindings', t => {
  const reject = invalid(t)
  reject('no imports', `${starts}\n${route}`)
  reject('present but unimported', script.replace(', checks', ''))
  reject('duplicate in group', script.replace(imports, `${imports}, repair`))
  reject('duplicate across lines', `from . use checks\n${script}`)
  reject('alias is not an import', script.replace(route, `pr as spare\n${route}`))
  reject('duplicate unused alias', script.replace(route, `checks as spare\nrepair as spare\n${route}`))
  reject('implicit name', script.replace('repair as repair', 'repair'))
})

test('startup consumes only the specified grammar and the whole file', t => {
  const reject = invalid(t)
  reject('other path', script.replace('from .', 'from ./'))
  reject('empty name', script.replace(', repair', ', , repair'))
  reject('late import', script.replace(', checks', '').replace('checks as', 'from . use checks\nchecks as'))
  reject('arguments', script.replace('repair as', 'repair() as'))
  reject('with clause', script.replace('as pr', 'as pr with {}'))
  reject('inline comment', script.replace(imports, `${imports} // tools`))
  reject('unknown statement', `ignore me\n${script}`)
  reject('second handler', `${script}\n${route}`)
  reject('trailing text', `${script}\njunk`)
})

test('every event, step and failure arm must resolve to a valid typed route', t => {
  const reject = invalid(t)
  reject('missing event alias', script.replace('@pr#', '@feedback#'))
  reject('import without start', script.replace('repair as repair\n', ''))
  reject('missing success alias', script.replace('@verifier:', '@checks:'))
  reject('missing refusal alias', script.replace('@pr:', '@feedback:'))
  reject('wrong role', script.replace('@repair:', '@verifier:'))
  reject('wrong event', script.replace('#commented', '#other'))
  reject('wrong error', script.replace('NeedsDecision', 'OtherError'))
})
