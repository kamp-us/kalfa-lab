import assert from 'node:assert/strict'

export async function check({dispatcher, PendingDelivery, Effect}) {
  const event = (id, alias, name) => ({id, source: [alias, name], data: {}})
  const key = id => JSON.stringify(['delivered', id])
  const host = (events, dispatch) => ({log: Effect.succeed({events}), dispatch})

  function journal(hosts, deliver) {
    const saved = new Map(), writes = [], prompts = [], handled = []
    const progress = {
      load: k => saved.get(k),
      save(k, value) {
        writes.push([k, value])
        saved.set(k, value)
      }
    }
    function reopen() {
      prompts.length = handled.length = writes.length = 0
      const ask = e => prompts.push(e.id)
      async function handle(e) {
        assert.ok(prompts.includes(e.id), `missing prompt before handling ${e.id}`)
        handled.push(e.id)
        return deliver(e)
      }
      const dispatch = dispatcher({}, {hosts, handle}, () => undefined, {progress, ask})
      return dispatch()
    }
    function verify(attempts, finished, cumulative) {
      assert.deepEqual([...handled].sort(), [...attempts].sort(), 'delivery attempts')
      assert.deepEqual([...prompts].sort(), [...attempts].sort(), 'prompts')
      const entries = ids => ids.map(id => [key(id), true])
      assert.deepEqual([...writes].sort(), entries(finished).sort(), 'new progress writes')
      assert.deepEqual(saved, new Map(entries(cumulative)), 'persisted progress')
    }
    return {reopen, verify, handled}
  }

  // Four passes: isolate a waiting child in either traversal order, then reopen.
  for (const waitingFirst of [true, false]) {
    let waits = 0, visits = 0
    const events = []
    const waiting = ['waiting', host([], async () => {
      waits++
      throw new PendingDelivery('wait')
    })]
    const healthy = ['healthy', host(events, async () => {
      if (++visits === 1) events.push(event('commit', 'healthy', 'ready'))
    })]
    const hosts = new Map(waitingFirst ? [waiting, healthy] : [healthy, waiting])
    const run = journal(hosts, () => 'done')
    for (const pass of [1, 2]) {
      const before = visits
      await assert.rejects(run.reopen(), PendingDelivery)
      assert.equal(waits, pass, 'one waiting child attempt per pass')
      assert.ok(visits > before, 'healthy child must still run')
      const fresh = pass === 1 ? ['commit'] : []
      run.verify(fresh, fresh, ['commit'])
    }
  }

  // Two passes: a fatal child failure must escape, then recovery can succeed.
  const failure = new Error('fatal child failure')
  let broken = true, visits = 0
  const child = host([], async () => {
    visits++
    if (broken) throw failure
  })
  const fatal = journal(new Map([['child', child]]), () => 'done')
  await assert.rejects(fatal.reopen(), error => error === failure)
  fatal.verify([], [], [])
  const before = visits
  broken = false
  await fatal.reopen()
  assert.ok(visits > before)
  fatal.verify([], [], [])

  // Four passes: ongoing wait, repeated wait, FIFO release, then clean reopen.
  const left = [event('head', 'left', 'work'), event('tail', 'left', 'work'),
    event('other', 'left', 'notice')]
  const right = []
  let ready = false
  const run = journal(new Map([['left', host(left)], ['right', host(right)]]), e => {
    const [alias, name] = e.source
    if (alias === 'left' && name === 'work' && e.id === 'head') {
      if (!right.length) right.push(event('late', 'right', 'work'))
      if (!ready) return 'pending'
    }
    return 'done'
  })
  const independent = ['other', 'late']
  await assert.rejects(run.reopen(), PendingDelivery)
  run.verify(['head', ...independent], independent, independent)
  await assert.rejects(run.reopen(), PendingDelivery)
  run.verify(['head'], [], independent)
  ready = true
  const fifo = ['head', 'tail'], all = [...independent, ...fifo]
  await run.reopen()
  assert.deepEqual(run.handled, fifo)
  run.verify(fifo, fifo, all)
  await run.reopen()
  run.verify([], [], all)
}
