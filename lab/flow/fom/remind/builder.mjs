import assert from 'node:assert/strict'

const script = `from . use watch, brief
use @book

watch --path "./exports" as files
brief as report

events reported @report#reported

on @files#scanned (
  -> { path: .path, change: .change, notes: @book.active }
  -> @report:review
)
`
const a = './exports/a.wav', b = './exports/b.wav', r = './renders/a.wav'
const mine = [`${a}:first`, `${b}:private`, `${a}: second`, `${a}.bak: no`, `prefix${a}: no`]
const can = [`${b}: Can`, `${a}: Can`, `${r}: Can`]
const scan = (change, path = a, cut) => ({op:'scan', path, change, cut})
const archive = (book, id) => ({op:'archive', book, id})
const add = (book, text) => ({op:'add', book, text})
const inspect = {op:'inspect'}, restart = {op:'restart'}
const rows = texts => texts.map((text, i) => ({id:7+i, text}))
const m = rows(mine), c = rows(can)
const updated = [...m.slice(1), {id:12, text:`${a}:third`}]

// Each case supplies the complete rows and matching IDs independently. No
// path matcher, book store, queue algorithm or parser from the subject here.
function example(book, source = script, key = 'book', forward = true, books = {mine, can}) {
  const steps = [], expected = []
  const state = {pending:[], reads:[], saved:[], sends:[], lookups:[], inputs:[], replies:[], reports:[], public:[], exit:null}
  const absent = step => step
  function admission(step) { state.pending.push(step.change) }
  function reading(step, notes) { state.reads.push({book, change:step.change, notes}) }
  function request(step, notes) { return {path:step.path, change:step.change, notes} }
  function commit(step, notes, ids) {
    const packet = request(step, notes)
    state.saved.push(packet)
    state.sends.push(packet)
    state.inputs.push(packet)
    state.reports.push({path:step.path, change:step.change, ids})
  }
  function finish(step, notes, ids) {
    state.pending.shift()
    state.replies.push(request(step, ids.map(id => notes.find(row => row.id === id))))
    if (forward) state.public.push({path:step.path, change:step.change, ids})
  }
  function complete(step, notes, ids) {
    reading(step, notes)
    commit(step, notes, ids)
    finish(step, notes, ids)
  }
  function observe(step, effect = absent, exit = null) {
    steps.push(step)
    effect(step)
    expected.push(structuredClone({...state, exit}))
  }
  function success(step, notes, ids) {
    observe(step, () => { admission(step); complete(step, notes, ids) })
  }
  async function verify(run) {
    const start = `remind with { ${key}: @${book} } as today`
    const actual = await run(structuredClone({source, start, books, steps}))
    assert.equal(actual.length, expected.length)
    for (const [i, snapshot] of actual.entries()) {
      for (const [name, value] of Object.entries(expected[i])) {
        assert.deepEqual(snapshot[name], value, `${book} ${i+1} ${JSON.stringify(steps[i])}: ${name}`)
      }
      assert.deepEqual(snapshot, expected[i])
    }
    // Mutations after return must not reach a later snapshot.
    actual[0].pending.push('edited')
    const first = actual.findIndex(item => item.inputs.length)
    if (first >= 0) actual[first].inputs[0].notes.push({id:1000, text:'other'})
    for (let i = 1; i < actual.length; i++) if (i !== first) assert.deepEqual(actual[i], expected[i])
  }
  return {observe, success, admission, reading, commit, finish, complete, verify,
    lookup(step, notes) { state.lookups.push(request(step, notes)) }}
}

export async function check(run) {
  // 3 x 6: identical inputs, change only selection, then only visibility.
  for (const [book, forward] of [['mine', true], ['can', true], ['mine', false]]) {
    const job = example(book, forward ? script : script.replace('events reported @report#reported', ''), 'book', forward)
    const own = book === 'mine'
    job.observe(inspect)
    job.success(scan('A'), own ? m : c, own ? [7,9] : [8])
    job.observe(archive('mine',7))
    job.success(scan('B'), own ? m.slice(1) : c, own ? [9] : [8])
    job.success(scan('C','./exports/empty'), own ? m.slice(1) : c, [])
    job.observe(restart)
    await job.verify(run)
  }
  // 2 x 7: identical journal edits between a cut and a restart.
  for (const cut of ['mapped','answered']) {
    const job = example('mine')
    const interrupted = scan('Q', a, cut)
    job.success(scan('P'), m, [7,9])
    job.observe(interrupted, step => {
      job.admission(step)
      job.reading(step, m)
      if (cut === 'answered') job.commit(step, m, [7,9])
    }, cut === 'mapped' ? 71 : 72)
    job.observe(archive('mine',7))
    job.observe(add('mine',`${a}:third`))
    job.observe(inspect)
    job.observe(restart, () => {
      if (cut === 'mapped') job.complete(interrupted, updated, [9,12])
      else { job.lookup(interrupted,m); job.finish(interrupted,m,[7,9]) }
    })
    job.success(scan('R'), updated, [9,12])
    await job.verify(run)
  }
  // 7: two queued scans, split by a reopen with the selected handle closed.
  {
    const job = example('can')
    const first = scan('X',b), second = scan('Y')
    job.observe({op:'offline'})
    job.observe(first, job.admission)
    job.observe(restart)
    job.observe(second, job.admission)
    job.observe(add('mine', `${a}: not Can`))
    job.observe({op:'online'}, () => { job.complete(first,c,[7]); job.complete(second,c,[8]) })
    job.observe(restart)
    await job.verify(run)
  }
  // 3: consistent aliases (not a change to 'reported'), wrong root, nested, empty book.
  {
    const edited = script.replaceAll('@book','@journal').replaceAll('files','drops')
      .replace(/\breport\b/g,'desk').replace('./exports','./renders')
    const job = example('mine', edited, 'journal', true, {mine:[],can})
    job.observe(scan('A'))
    job.observe(scan('B','./renders/sub/a.wav'))
    job.success(scan('C',r), [], [])
    await job.verify(run)
  }
}
