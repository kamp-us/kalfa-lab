import assert from 'node:assert/strict'
import test from 'node:test'
import { atRecipients } from './Save.laws.ts'
import { run } from './subject.mjs'

// If a missing ID releases a queued request, its later legitimate send may
// retrieve the same answer. The final journal alone can't tell us when it ran.
for (const actor of ['scout', 'noor']) {
  for (const includePrivate of [false, true]) {
    test(`Unbound ${actor} request leaves ${includePrivate ? 'both pending Saves' : 'one pending Save'} alone`, async () => {
      const text = 'cart.ts'
      const attempts = includePrivate ? ['3', '1', '4', '2'] : ['3', '1', '2']
      const setup = [
        ['bind', 'a1', 'notes', 'A'],
        ['prepare', actor, 'project', 'notes', '1', text],
        ['bind', 'project', 'notes', 'C'],
        ['prepare', actor, 'project', 'notes', '2', text],
        ['bind', 'project', 'notes', 'D'],
        ['reopen'],
        ['prepare', 'ada', 'project', 'notes', '3', text],
      ]
      if (includePrivate) setup.push(['prepare', 'ada', 'personal', 'notes', '4', text])
      const trace = await run([...setup, ...attempts.map(id => ['send', id]), ['reopen']])
      const { flows, books } = trace[0]
      const check = atRecipients(flows, books)
      const project = { actor, flow: flows.project, text, name: 'notes' }
      const prepared = [
        { ...project, id: '1', notebook: null },
        { ...project, id: '2', notebook: books.C },
        { ...project, id: '3', actor: 'ada', notebook: books.D },
      ]
      if (includePrivate) prepared.push({ ...project, id: '4', actor: 'ada', flow: flows.a1, notebook: books.A })
      const sent = []
      for (const [i, snapshot] of trace.slice(setup.length).entries()) {
        const id = attempts[i]
        if (id === '1') assert.equal(snapshot.result, 'unbound')
        else if (id !== undefined) {
          sent.push(id)
          assert.deepEqual(snapshot.result, { id: 7, text })
        }
        const action = id === undefined ? 'reopen' : `release ${id}`
        assert.equal(check({ prepared, sent }, snapshot), 'pass', action)
        assert.equal(check({ prepared, sent }, JSON.parse(JSON.stringify(snapshot))), 'pass', `replay ${action}`)
      }
    })
  }
}
