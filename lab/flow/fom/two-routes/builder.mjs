import assert from 'node:assert/strict'

const header = `from . use watch, brief, audit
use @book

watch --path "./exports" as files
brief as report
audit as log

events reported @report#reported

`
const review = `on @files#scanned (
  -> { path: .path, change: .change, notes: @book.active }
  -> @report:review
)`
const record = `on @files#scanned (
  -> @log:record
)`
const normal = header + review + '\n\n' + record + '\n'
const reversed = header + record + '\n\n' + review + '\n'
const start = 'remind with { book: @mine } as today'
const mix = './exports/mix.wav', other = './exports/other.wav', render = './renders/mix.wav'
const texts = [`${mix}:first`, `${other}: cue`, `${mix}: next`, `${mix}.bak: no`, `pre${mix}: no`]
const rows = texts.map((text, i) => ({id:7+i, text}))
const later = {id:12, text:`${mix}: last`}
const changed = [...rows.slice(1), later]
const scan = (change, path = mix) => ({path, change})
const offline = {op:'offline'}, online = {op:'online'}, restart = {op:'restart'}, inspect = {op:'inspect'}

// Each history names its own admissions, exact reads and matching IDs. No
// script parser, availability model, matching or replay logic from the host.
function history(source, notes = texts) {
  const steps = [], expected = []
  const state = { pending:[], auditSends:[], auditLookups:[], audit:[], reads:[],
    reviewSends:[], inputs:[], replies:[], public:[], exit:null }
  function observe(step, exit = null) {
    steps.push(step)
    expected.push(structuredClone({...state, exit}))
  }
  function reviewed(event, notes, ids) {
    state.reads.push({change:event.change, notes})
    state.reviewSends.push({...event, notes})
    state.inputs.push({...event, notes})
    state.replies.push({...event, notes:ids.map(id => notes.find(row => row.id === id))})
    state.public.push({...event, ids})
  }
  function audited(event) {
    state.auditSends.push(event)
    state.audit.push(event)
  }
  return {
    observe,
    wait(event, cut) {
      audited(event)
      state.pending.push(event.change)
      observe({op:'scan', ...event, ...(cut && {cut})}, cut === 'answered' ? 74 : cut === 'done' ? 73 : null)
    },
    ready(event, notes, ids) {
      audited(event)
      reviewed(event, notes, ids)
      observe({op:'scan', ...event})
    },
    recover(event) {
      state.auditLookups.push(event)
      observe(restart)
    },
    drain(...reviews) {
      state.pending = []
      for (const args of reviews) reviewed(...args)
      observe(online)
    },
    async verify(run) {
      const actual = await run(structuredClone({source, start, notes, steps}))
      assert.ok(Array.isArray(actual))
      assert.equal(actual.length, steps.length)
      for (const [i, row] of expected.entries()) {
        assert.ok(actual[i])
        for (const key of Object.keys(row)) {
          assert.deepEqual(actual[i][key], row[key], `step ${i+1} ${JSON.stringify(steps[i])}: ${key}`)
        }
        assert.deepEqual(actual[i], row)
      }
      // A shared array or nested row can give an earlier observer write access
      // to a later snapshot even when their serialized contents look correct.
      const seen = new Set()
      function visit(value, local) {
        if (!value || typeof value !== 'object' || local.has(value)) return
        assert.ok(!seen.has(value), 'snapshots must be detached')
        local.add(value)
        for (const field of Object.values(value)) visit(field, local)
      }
      for (const snapshot of actual) {
        const local = new Set()
        visit(snapshot, local)
        for (const object of local) seen.add(object)
      }
    },
  }
}

export async function check(run) {
  // 2 x 10: same scans and interruptions; only block order changes.
  for (const source of [normal, reversed]) {
    const h = history(source)
    const a = scan('z9',other), b = scan('A1')
    h.ready(scan('a1'), rows, [7,9])
    h.observe(offline)
    h.wait(a)
    h.wait(b,'answered')
    h.recover(b)
    h.observe(restart)
    h.observe({op:'archive', id:7})
    h.observe({op:'add', text:later.text})
    h.drain([a,changed,[8]], [b,changed,[9,12]])
    h.observe(restart)
    await h.verify(run)
  }
  // 2 x 6: confirmed Audit, ready empty Notes and fresh work on the same path.
  for (const source of [normal, reversed]) {
    const h = history(source, [])
    const a = scan('X')
    h.observe(offline)
    h.wait(a,'done')
    h.observe(restart)
    h.drain([a,[],[]])
    h.ready(scan('Y'), [], [])
    h.observe(restart)
    await h.verify(run)
  }
  // 6: no interruptions, two same-path exports waiting, edits alone do not send.
  {
    const h = history(normal, [texts[0]])
    const a = scan('9'), b = scan('1')
    h.observe(offline)
    h.wait(a)
    h.observe({op:'archive', id:7})
    h.wait(b)
    h.observe(inspect)
    h.drain([a,[],[]], [b,[],[]])
    await h.verify(run)
  }
  // 4: author-controlled aliases and admission, edit a live book, no matches.
  {
    const source = reversed.replaceAll('files','drops').replace(/\breport\b/g,'desk')
      .replaceAll('log','ledger').replace('./exports','./renders')
    const h = history(source)
    h.observe({op:'scan', ...scan('x')})
    h.ready(scan('y',render),rows,[])
    const text = `${render}: now`
    h.observe({op:'add', text})
    h.ready(scan('z',render),[...rows,{id:12,text}],[12])
    await h.verify(run)
  }
}
