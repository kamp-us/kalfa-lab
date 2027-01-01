import assert from 'node:assert/strict'
import test from 'node:test'
import { Program } from '@kalfa/program'
import { Effect, Schema as S, SchemaGetter } from 'effect'
import { linkOperation } from './operation.ts'
import { link } from './engine.ts'
import { readScript } from './script.ts'

const item = S.Struct({ title: S.String, copies: S.Int })
const ticket = S.Struct({ reference: S.String })
const op = (input, success, error = S.Never) => ({ input, success, error })
const press = Program.make('Press', {
  args: {}, events: { submitted: item }, outputs: {}, operations: {
    prepare: op(item, ticket), print: op(ticket, S.String), proof: op(ticket, S.String),
    risky: op(ticket, S.String, S.String), archive: op(S.String, S.Boolean),
  },
})
const source = `from . use press
press as desk
press as east
press as west
operations publish --title --copies (
  -> @desk:prepare
  -> @east:print
)`
const build = (text = source, room = { press }) => linkOperation({ path: 'paper.fab', text }, room)
const input = { title: 'Sky', copies: 3 }
const request = { target: ['desk', 'publish'], notebook: 'outer', id: 'job', input }

test('editing a nested field after send or lookup cannot change the request', async () => {
  const packageInput = S.Struct({ label: S.Json })
  const ship = Program.make('Shipping', { args:{}, events:{}, outputs:{}, operations:{
    quote: op(packageInput, S.String),
  } })
  const job = build(`from . use ship
ship as ship
operations quote --label ( -> @ship:quote )`, {ship})
  const rows = new Map(), calls = []
  const open = () => Effect.runPromise(job.launch(({alias}) => Effect.succeed({
    alias, notebook:'shipping', async invoke(method, step) {
      calls.push([method, step.input.label.address])
      return {kind:'success',value:step.input.label.address}
    },
  }),{load:id => rows.get(id),save:(id,row) => rows.set(id,structuredClone(row))}))
  const quote = (client, method, before, after) => {
    const label = {address:before}
    const answer = client.invoke(method,{...request,target:['desk','quote'],input:{label}})
    label.address = after
    return answer
  }
  const saved = {kind:'success',value:'A'}
  assert.deepEqual(await quote(await open(),'send','A','B'),saved)
  const client = await open()
  assert.deepEqual(await quote(client,'lookup','B','A'),{kind:'unknown'})
  assert.deepEqual(await quote(client,'lookup','A','B'),saved)
  assert.deepEqual(calls,[['send','A'],['lookup','A']])
})

test('only the original request can look up its own final call, even for identical submissions', async () => {
  const rows = new Map(), calls = [], answers = new Map()
  const receipts = {
    load: id => rows.get(id),
    save: (id, value) => rows.set(id, JSON.parse(JSON.stringify(value))),
  }
  const open = () => Effect.runPromise(build().launch(({alias}) => Effect.succeed({
    alias, notebook: `inner/${alias}`,
    async invoke(method, step) {
      calls.push({method,step})
      if (alias === 'desk') return {kind:'success',value:{reference:step.input.title}}
      if (method === 'send') {
        assert.deepEqual([...rows.values()].at(-1).final,step, 'save before sending')
        answers.set(step.id,`ticket ${answers.size + 1}`)
        return {kind:'unknown'}
      }
      return {kind:'success',value:answers.get(step.id)}
    },
  }), receipts))
  const another = {...request,id:'second'}
  const first = await open()
  for (const call of [request,another]) assert.deepEqual(await first.invoke('send',call),{kind:'unknown'})
  const [original,last] = calls.filter(call => call.step.target[1] === 'print')
  assert.notEqual(original.step.id,last.step.id)
  const resumed = await open()
  for (const change of [{id:'missing'},{notebook:'other'},{target:['other','publish']},
    {input:{...input,copies:4}}]) {
    assert.deepEqual(await resumed.invoke('lookup',{...request,...change}),{kind:'unknown'})
  }
  assert.equal(calls.length,4)
  for (const [call,n] of [[another,2],[request,1],[another,2]]) {
    assert.deepEqual(await resumed.invoke('lookup',call),{kind:'success',value:`ticket ${n}`})
  }
  assert.deepEqual(calls.slice(4),[last,original,last].map(({step}) => ({method:'lookup',step})))
})

test('the named operation runs the selected instance and method, returning its own last reply', async () => {
  for (const [name, alias, method] of [
    ['publish','east','print'], ['publish','west','print'], ['publish','east','proof'], ['review','east','proof'],
  ]) {
    const job = build(source.replace('publish', name).replace('east:print', `${alias}:${method}`)
      .replace('--title --copies', '--copies --title'))
    assert.deepEqual(Object.keys(job.program.operations), [name])
    const declaration = job.program.operations[name]
    assert.equal(declaration.input, item)
    assert.equal(declaration.success, S.String)
    assert.equal(declaration.error, S.Never)
    const calls = []
    const client = await Effect.runPromise(job.launch(({alias}) => Effect.succeed({
      alias, notebook: `inner/${alias}`,
      async invoke(action, { target, notebook, input }) {
        calls.push([alias, action, target, notebook, input])
        const value = alias === 'desk' ? { reference: input.title } : `${alias}/${target[1]}/${input.reference}`
        return { kind: 'success', value }
      },
    })))
    const send = { ...request, target: ['desk', name] }
    assert.deepEqual(await client.invoke('send', send), { kind: 'success', value: `${alias}/${method}/Sky` })
    assert.deepEqual(calls, [
      ['desk', 'send', ['desk','prepare'], 'inner/desk', input],
      [alias, 'send', [alias,method], `inner/${alias}`, { reference: 'Sky' }],
    ])
    await assert.rejects(client.invoke('send', { ...send, target: ['other', 'missing'] }), /Missing operation/)
    await assert.rejects(client.invoke('send', { ...send, input: { title: 'Sky' } }), /Invalid input/)
    assert.deepEqual(await client.invoke('lookup', send), { kind: 'unknown' })
    assert.equal(calls.length, 2)
  }
})

test('reject unsupported bodies, mismatched names, invalid starts and calls during linking', () => {
  for (const fields of ['', '--title', '--title --title', '--name --copies', '--title --copies --cost',
    '{ title, copies }', 'title copies', '--title 4 --copies', '--title, --copies', '--title --copies --title']) {
    assert.throws(() => build(source.replace('--title --copies', fields)), /input flags/)
  }
  for (const text of [
    source.replace('press as desk', 'press as west'), source.replace('press as west', 'other as west'),
    source.replace('press as west', 'press --unknown "x" as west'), source.replace('@desk:', '@press:'),
    source.replace('east:print', 'east:risky'), source.replace('desk:prepare', 'desk:missing'),
    source.replace('desk:prepare', 'desk:print').replace('east:print', 'east:prepare'),
    source.replace(/\([\s\S]+/, '()'), source.replace('-> @desk', '-> { title: .title } -> @desk'),
    source.replace('-> @east', '$ticket -> @east'), source.replace('operations', 'use @book\noperations'),
    source + '\non @desk#submitted ( -> @desk:prepare )', source + '\noperations x --title --copies ( -> @desk:prepare )',
    source + ' extra', source.replace('operations', 'events submitted @desk#submitted\noperations'),
  ]) assert.throws(() => build(text), text)
  assert.throws(() => build(source, {}), /Missing native Program press/)
})

test('an argument survives calls and maps even when no reply contains its field', async () => {
  const mapped = source.replace('  -> @east:print', `  -> @east:print
  -> { reference: $title }
  -> @west:proof`)
  const calls = []
  const client = await Effect.runPromise(build(mapped).launch(({alias}) => Effect.succeed({
    alias, notebook:alias, async invoke(_, {input}) {
      calls.push(input)
      const value = alias === 'desk' ? {reference:'job-19'} : alias === 'east' ? 'printed' : input.reference
      return {kind:'success', value}
    },
  })))
  assert.deepEqual(await client.invoke('send',request), {kind:'success', value:'Sky'})
  assert.deepEqual(calls,[input,{reference:'job-19'},{reference:'Sky'}])
  assert.throws(() => build(mapped.replace('$title','.title')), /Unknown field .title/)
  assert.throws(() => build(mapped.replace('$title','$copies')), /Wrong schema for field reference/)
  assert.throws(() => build(mapped.replace('$title','$reference')), /Unknown name \$reference/)
  assert.throws(() => build(mapped.replace('--copies (','--copies -> { book: .title } (')), /input flags/)
})

test('one original flag, two changing replies and a connector that reuses its input', async () => {
  for (const field of ['commit','my-commit']) {
    const rev = S.Struct({[field]:S.String})
    const pair = S.Struct({requested:S.String, actual:S.String})
    const tool = Program.make('Tool', {args:{}, events:{}, outputs:{}, operations:{
      resolve:op(rev,rev), record:op(pair,pair),
    }})
    const job = build(`from . use tool
tool as tree
operations run --${field} (
  -> @tree:resolve
  -> @tree:resolve
  -> { requested: $${field}, actual: .${field} }
  -> @tree:record
)`, {tool})
    const seen = []
    const client = await Effect.runPromise(job.launch(({alias}) => Effect.succeed({
      alias, notebook:alias, async invoke(_, {input,target}) {
        seen.push(structuredClone(input))
        if (target[1] === 'resolve') input[field] += '!'
        return {kind:'success', value:input}
      },
    })))
    const packet = {[field]:'a'}
    const reply = client.invoke('send',{...request, target:['outer','run'],input:packet})
    assert.equal(packet[field],'a')
    packet[field] = 'later'
    const value = {requested:'a',actual:'a!!'}
    assert.deepEqual(await reply,{kind:'success', value})
    assert.deepEqual(seen,[{[field]:'a'},{[field]:'a!'},value])
  }
})

test('mapped optional arguments stay absent, including with asynchronous codecs', async () => {
  const revision = S.String.pipe(S.decodeTo(S.String, {
    decode: SchemaGetter.transformEffect(value => Effect.promise(async () => value)),
    encode: SchemaGetter.passthrough(),
  }))
  const data = S.Struct({commit:S.optionalKey(revision)})
  const tool = Program.make('Tool',{args:{},events:{},outputs:{},operations:{echo:op(data,data)}})
  const job = build(`from . use tool
  tool as tree
  operations run --commit (
    -> @tree:echo
    -> { commit: $commit }
    -> @tree:echo
  )`, {tool})
  const seen = []
  const client = await Effect.runPromise(job.launch(({alias}) => Effect.succeed({
    alias, notebook:alias, async invoke(_, {input}) {
      seen.push(structuredClone(input))
      return {kind:'success', value:input}
    },
  })))
  const send = input => client.invoke('send',{...request, target:['outer','run'],input})
  for (const value of [{},{commit:'a'},{}]) {
    assert.deepEqual(await send(value),{kind:'success',value})
  }
  assert.deepEqual(seen,[{},{},{commit:'a'},{commit:'a'},{},{}])
  await assert.rejects(send({commit:undefined}),/Invalid input/)
  assert.equal(seen.length,6)
})

test('missing call and wrong direct schema point at the offending @, even after moving it', () => {
  for (const [indent, line, column] of [['  ', 7, 6], ['\n     ', 8, 9]]) {
    for (const [operation, code] of [['absent','fabsh/missing-operation'], ['prepare','fabsh/wrong-input']]) {
      const text = source.replace('  -> @east:print', `${indent}-> @east:${operation}`)
      assert.throws(() => build(text), ({ diagnostic: { declared, fields } }) => {
        assert.equal(declared.code, code)
        assert.deepEqual(fields.location, { _tag: 'repo', path: 'paper.fab', line, column })
        assert.match(fields.hint, /@east:/)
        return true
      })
    }
  }
})

test('the outer event sees the inferred final schema, not the original longer chain', () => {
  const file = { path: 'caller.fab', text: `from . use press, paper
press as east
paper as desk
on @east#submitted ( -> @desk:publish -> @east:archive )` }
  const caller = paper => link(readScript(file), { press, paper })
  caller(build().program)
  const short = build(source.replace('  -> @east:print', ''))
  assert.equal(short.program.operations.publish.success, ticket)
  assert.throws(() => caller(short.program), error => {
    assert.equal(error.message, 'Wrong input schema for east:archive')
    assert.equal(error.diagnostic.declared.code, 'fabsh/wrong-input')
    assert.equal(error.diagnostic.fields.location.column, file.text.split('\n')[3].indexOf('@east:archive') + 1)
    return true
  })
})

class Jammed extends S.TaggedError()('Jammed', { code: S.NumberFromString }) {}
class OtherJam extends S.TaggedError()('Jammed', { code: S.NumberFromString }) {}
class Cancelled extends S.TaggedError()('Cancelled', {}) {}
const printer = Program.make('Printer', {
  args: {}, events: press.events, outputs: {}, operations: {
    ...press.operations, print: op(ticket, S.String, Jammed), stop: op(item, ticket, Cancelled),
    mixed: op(ticket, S.String, S.Union([Jammed, Cancelled])), notify: op(Jammed, S.Boolean),
  },
})
const printJob = (text = source) => build(text, {press: printer})
const listener = (paper, handler) => link(readScript({ path: 'listener.fab', text: `from . use press, paper
press as east
paper as desk
on @east#submitted ( -> @desk:publish -> @east:archive ${handler} )` }), {press: printer, paper})

test('only a single tagged final refusal is public; the caller must handle it before launch', () => {
  const {program} = printJob()
  assert.equal(program.operations.publish.error, Jammed)
  listener(program, 'on Jammed -> @east:notify')
  assert.throws(() => listener(program, ''), {message:'Unhandled Jammed from @desk:publish'})
  assert.throws(() => listener(program, 'on Cancelled -> @east:notify'), {message:'Call must declare tagged error Cancelled'})
  assert.throws(() => link(readScript({path:'event.fab',text:`from . use paper, press
paper as desk
press as east
on @east#submitted ( -> @desk:publish )`}), {paper:program, press}), {message:'Unhandled Jammed from @desk:publish'})
  assert.throws(() => printJob(source.replace('desk:prepare','desk:stop')), /Unhandled Cancelled from @desk:stop/)
  assert.throws(() => printJob(source.replace('@east:print', '@east:print -> @east:archive')), /Unhandled Jammed from @east:print/)
  for (const name of ['mixed','risky']) {
    assert.throws(() => printJob(source.replace('east:print', `east:${name}`)), /Unhandled error from @east:/)
  }
})

test('forward the actual final error on ephemeral send, recorded send and reopened lookup', async () => {
  for (const [job, Failure] of [[printJob(), Jammed], [printJob(source.replace('prepare','stop').replace('  -> @east:print','')), Cancelled]]) {
    assert.equal(job.program.operations.publish.error, Failure)
    let saved, error
    const calls = []
    const open = store => Effect.runPromise(job.launch(({alias}) => Effect.succeed({
      alias, notebook:alias, async invoke(method, step) {
        if (step.target[1] === 'prepare') return {kind:'success', value:{reference:'first'}}
        calls.push(method)
        error = Failure === Jammed ? new Jammed({code:calls.length}) : new Cancelled()
        return {kind:'failure', error}
      },
    }), store))
    const receipts = {load:() => saved, save:(_, row) => { saved = structuredClone(row) }}
    for (const [method, store] of [['send'], ['send', receipts], ['lookup', receipts]]) {
      const answer = await (await open(store)).invoke(method, request)
      assert.equal(answer.kind, 'failure')
      assert.equal(answer.error, error)
      assert.ok(answer.error instanceof Failure)
    }
    assert.deepEqual(calls, ['send','send','lookup'])
  }
})

test('same-tag lookalikes cannot reach a caller on send or receipt lookup', async () => {
  const job = printJob()
  const caller = listener(job.program, 'on Jammed -> @east:notify')
  for (const bad of [new OtherJam({code:7}), {_tag:'Jammed',code:7}]) {
    for (const method of ['send','lookup']) {
      let saved, progress
      const attempts = [], downstream = []
      const client = await Effect.runPromise(job.launch(({alias}) => Effect.succeed({
        alias, notebook:alias, async invoke(action, step) {
          if (step.target[1] === 'prepare') return {kind:'success',value:{reference:'first'}}
          attempts.push(action)
          return action === method ? {kind:'failure',error:bad} : {kind:'unknown'}
        },
      }), {load:() => saved, save:(_, row) => { saved = structuredClone(row) }}))
      const host = await Effect.runPromise(caller.launch(({alias}) => Effect.succeed({
        alias, notebook:alias, async invoke(action, step) {
          if (alias === 'desk') return client.invoke(action, step)
          downstream.push(step.target)
          return {kind:'success',value:true}
        },
      })))
      const run = () => host.handle({id:'one',source:['east','submitted'],data:input}, {
        load:() => progress, save:(_, row) => { progress = structuredClone(row) }, mapped:assert.fail,
      })
      if (method === 'lookup') assert.equal(await run(), 'pending')
      await assert.rejects(run(), /Unexpected failure from @east:print/)
      assert.deepEqual(attempts, method === 'lookup' ? ['send','lookup'] : ['send'])
      assert.deepEqual(downstream, [])
    }
  }
})

test('no continuation or fabricated success when the first reply is missing', async () => {
  for (const kind of ['unknown', 'notAccepted']) {
    const calls = []
    const client = await Effect.runPromise(build().launch(({alias}) => Effect.succeed({
      alias, notebook: alias, async invoke() { calls.push(alias); return { kind } },
    })))
    assert.deepEqual(await client.invoke('send', request), { kind: 'unknown' })
    assert.deepEqual(calls, ['desk'])
  }
})
