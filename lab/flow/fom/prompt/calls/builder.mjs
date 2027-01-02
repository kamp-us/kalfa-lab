import assert from 'node:assert/strict'

export async function check(run) {
  const first = {id:7, text:'Blue bell'}
  const other = {id:7, text:'Blue sky'}
  const second = {...first, id:8}
  const line = text => ({op:'line', text})
  function submit(actor, operation, input, reply, event) {
    const [[flag, value]] = Object.entries(input)
    return {
      step:line(`@${actor}:${operation} --${flag} ${JSON.stringify(value)}`),
      actor, operation, input, reply, event,
    }
  }
  const save = (book, note) => submit(book, 'save', {text:note.text},
    {kind:'saved', book, ...note}, {name:'saved', data:note})
  const search = (book, ...notes) => submit(book, 'search', {text:'Blue'},
    {kind:'found', book, notes})
  const archive = (reply, event) => submit('mine', 'archive', {id:7}, reply, event)
  const undo = (reply, event) => submit('mine', 'undoArchive', {edit:41}, reply, event)
  const invalid = text => ({step:line(text)})
  const restart = {step:{op:'restart'}, reply:null}
  const all = {step:{op:'all'}}
  const plan = [
    save('mine', first), save('can', other),
    search('mine', first), search('can', other),
    invalid('@mine:archive --id 7.5'),
    invalid('@can:missing --id 7'),
    invalid('@mine:save --text Blue --text Red'),
    archive({kind:'success', value:{edit:41}}, {name:'archived', data:{id:7}}),
    archive({kind:'failure', error:{_tag:'NotActive', id:7}}),
    search('mine'), restart, all,
    undo({kind:'success', value:first}, {name:'restored', data:first}),
    undo({kind:'failure', error:{_tag:'Unavailable'}}),
    save('mine', second), search('mine', first, second), restart, all,
  ]
  const rows = await run(plan.map(({step}) => ({...step})))
  assert.ok(Array.isArray(rows))
  assert.equal(rows.length, plan.length)
  const notebooks = new Map()
  const sends = new Map()
  const answers = []
  const calls = []
  const events = []
  const nonempty = value => assert.ok(typeof value === 'string' && value.length > 0)

  for (const [i, item] of plan.entries()) {
    const row = rows[i]
    assert.ok(Array.isArray(row?.calls), `step ${i}: expected calls`)
    const {actor, operation, input, event} = item
    let reply = item.reply
    if (actor) {
      const send = row.calls[calls.length]
      nonempty(send?.request)
      nonempty(send?.notebook)
      const {request, notebook} = send
      assert.ok(!sends.has(request), `step ${i}: reused request`)
      if (!notebooks.has(actor)) {
        assert.ok(![...notebooks.values()].includes(notebook))
        notebooks.set(actor, notebook)
      }
      const expected = {method:'send', actor, notebook:notebooks.get(actor), operation, request, input}
      sends.set(request, expected)
      calls.push(expected)
      answers.push({actor, operation, request, input, reply})
      if (event) events.push({actor, ...event})
    } else if (item === all) {
      // Only the new lookup batch may be permuted; preserve its observed order thereafter.
      const pending = new Map(sends)
      for (const lookup of row.calls.slice(calls.length)) {
        const original = pending.get(lookup?.request)
        assert.ok(original, `step ${i}: unexpected or repeated lookup`)
        pending.delete(original.request)
        calls.push({...original, method:'lookup'})
      }
      assert.equal(pending.size, 0, `step ${i}: missing lookups`)
      reply = answers
    } else if (item !== restart) {
      nonempty(row.reply?.message)
      // Original check rejected a useful extra column in the diagnostic.
      assert.equal(row.reply.kind,'error')
      reply = row.reply
    }
    assert.deepEqual(row, {reply, calls, events}, `step ${i}: ${item.step.text ?? item.step.op}`)
  }
}
