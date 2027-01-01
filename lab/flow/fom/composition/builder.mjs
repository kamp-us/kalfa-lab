import assert from 'node:assert/strict'

const review = `on @files#scanned (
  -> { path: .path, change: .change, notes: @book.active }
  -> @report:review
)`
const record = `on @files#scanned (
  -> @log:record
)`
const single = `from . use watch, brief
use @book

watch --path "./exports" as files
brief as report

events reported @report#reported

${review}
`
const header = `from . use watch, brief, audit
use @book

watch --path "./exports" as files
brief as report
audit as log

events reported @report#reported

`
const paired = header + review + '\n\n' + record + '\n'
const reversed = header + record + '\n\n' + review + '\n'
const mix = './exports/mix.wav', cue = './exports/cue.wav'
const a = {path:mix, change:'z'}, b = {path:cue, change:'A'}, c = {path:mix, change:'a'}
const offline = {op:'offline'}, online = {op:'online'}, restart = {op:'restart'}
const archive = book => ({op:'archive', book, id:7})
const add = (book, text) => ({op:'add', book, text})

// Each history supplies exact expected rows, matching IDs and recovery steps.
// Check only public channels, including on steps with no expected progress.
function history(source, book, books, {audit = true, forward = true} = {}) {
  const start = `remind with { book: @${book} } as today`
  const steps = [], expected = []
  const state = {pending:[], reads:[], inputs:[], public:[], auditSends:[], auditLookups:[], audit:[]}
  function observe(step, exit = null) {
    steps.push(step)
    expected.push(structuredClone({...state, exit}))
  }
  function submit(event) {
    if (!audit) return
    state.auditSends.push(event)
    state.audit.push(event)
  }
  function reviewed(event, notes, ids) {
    state.reads.push({book, change:event.change, notes})
    state.inputs.push({...event, notes})
    if (forward) state.public.push({...event, ids})
  }
  return {
    observe,
    wait(event, cut, exit = null) {
      submit(event)
      state.pending.push(event.change)
      observe({op:'scan', ...event, ...(cut ? {cut} : {})}, exit)
    },
    recover(event) {
      state.auditLookups.push(event)
      observe(restart)
    },
    resume(...reviews) {
      state.pending = []
      for (const args of reviews) reviewed(...args)
      observe(online)
    },
    scan(event, notes, ids) {
      submit(event)
      reviewed(event, notes, ids)
      observe({op:'scan', ...event})
    },
    async verify(run) {
      const actual = await run(structuredClone({source, start, books, steps}))
      assert.ok(Array.isArray(actual))
      assert.equal(actual.length, steps.length)
      const seen = new Set()
      for (const [i, row] of expected.entries()) {
        const local = new Set()
        function detached(value) {
          if (!value || typeof value !== 'object' || local.has(value)) return
          assert.ok(!seen.has(value), `step ${i+1} shares earlier snapshot data`)
          local.add(value)
          for (const field of Object.values(value)) detached(field)
        }
        for (const [key, value] of Object.entries(row)) {
          assert.deepEqual(actual[i]?.[key], value, `@${book} step ${i+1} ${steps[i].op}: ${key}`)
          detached(actual[i][key])
        }
        for (const object of local) seen.add(object)
      }
    },
  }
}

export async function check(run) {
  // 3 × 8: only the handlers change. The same IDs exist in both books.
  const texts = [mix + ': before', cue + ': cue', mix + '.bak: no', mix + ': first', mix + ':second']
  const after = texts.slice(1).map((text, i) => ({id:8+i, text}))
  for (const source of [single, paired, reversed]) {
    const h = history(source, 'can', {mine:[mix + ': private'], can:texts}, {audit:source !== single})
    h.observe(offline)
    h.wait(a)
    h.observe(add('mine', cue + ': wrong'))
    h.wait(b)
    h.observe(restart)
    h.observe(archive('can'))
    h.resume([a, after, [10,11]], [b, after, [8]])
    h.scan(c, after, [10,11])
    await h.verify(run)
  }

  // 2 × 10: same script and identical initial rows. Only the chosen book changes.
  // A confirmed Audit needs no lookup; a lost answer needs one, not one per reopen.
  for (const book of ['mine','can']) {
    const text = mix + ': shared'
    const h = history(reversed, book, {mine:[text], can:[text]})
    h.observe(offline)
    h.wait(a, 'audit-done', 73)
    h.observe(restart)
    h.wait(b, 'audit-answered', 74)
    h.recover(b)
    h.observe(restart)
    h.observe(archive('mine'))
    const rows = book === 'mine' ? [] : [{id:7, text}]
    const ids = book === 'mine' ? [] : [7]
    h.resume([a, rows, ids], [b, rows, []])
    h.observe(restart)
    h.scan(c, rows, ids)
    await h.verify(run)
  }

  // 4: a private report still requires a fresh review and an independent Audit.
  const privateSource = paired.replace('events reported @report#reported', '')
    .replaceAll('files', 'drops').replaceAll('report', 'desk').replaceAll('log', 'ledger')
  const h = history(privateSource, 'mine', {mine:[], can:[cue + ': other']}, {forward:false})
  const text = mix + ': new'
  h.scan(a, [], [])
  h.observe(add('mine', text))
  h.observe(restart)
  h.scan(c, [{id:7, text}], [7])
  await h.verify(run)
}
