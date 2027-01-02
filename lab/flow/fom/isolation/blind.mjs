import assert from 'node:assert/strict'

export async function check({ dispatcher, PendingDelivery, Effect }) {
  for (const waitFirst of [true, false]) {
    const journals = { gate: [], worker: [], inbox: [], requests: [] }
    const event = (alias, name, id) => ({ id, source: [alias, name], data: {} })
    const head = event('requests', 'request', 'head')
    const tail = event('requests', 'request', 'tail')
    const job = event('worker', 'job', 'job')
    const notice = event('inbox', 'notice', 'notice')
    journals.requests.push(head, tail)
    const all = [head, tail, job, notice]
    const key = e => JSON.stringify(['delivered', e.id])
    const saved = new Map()
    const finished = new Set()
    let published = false
    let announced = false
    let childBlocked = true
    let headBlocked = true

    async function reopen(expected) {
      const trace = []
      const calls = id => trace.filter(x => x === id).length
      const hosts = new Map()
      const aliases = waitFirst ? ['gate', 'worker'] : ['worker', 'gate']
      for (const alias of [...aliases, 'inbox', 'requests']) {
        const host = { log: Effect.succeed({ events: journals[alias] }) }
        if (alias === 'gate') host.dispatch = async () => {
          trace.push('gate')
          if (childBlocked) throw new PendingDelivery('wait')
        }
        if (alias === 'worker') host.dispatch = async () => {
          trace.push('worker')
          if (!published) {
            published = true
            journals.worker.push(job)
          }
        }
        hosts.set(alias, host)
      }
      const progress = {
        load: k => saved.get(k),
        save(k, value) {
          assert.equal(value, true)
          assert.ok(finished.has(k), `premature save ${k}`)
          saved.set(k, value)
          trace.push(`save:${k}`)
        }
      }
      function identify(e) {
        const original = all.find(x => x.id === e.id)
        assert.ok(original)
        assert.deepEqual(e.source, original.source)
        return original.id
      }
      function ask(e) { trace.push(`ask:${identify(e)}`) }
      async function handle(e) {
        const id = identify(e)
        assert.ok(calls(`ask:${id}`) > 0, `missing prompt before ${id}`)
        assert.ok(!finished.has(key(e)), `repeated delivery: ${id}`)
        trace.push(`handle:${id}`)
        if (id === 'head') {
          if (!announced) {
            announced = true
            journals.inbox.push(notice)
          }
          if (headBlocked) return 'pending'
        }
        if (id === 'tail') assert.ok(finished.has(key(head)), 'FIFO violation')
        finished.add(key(e))
        return 'done'
      }
      const dispatch = dispatcher({}, { hosts, handle }, () => undefined, { progress, ask })
      if (childBlocked || headBlocked) await assert.rejects(dispatch(), PendingDelivery)
      else await dispatch()
      const context = JSON.stringify({ waitFirst, childBlocked, headBlocked, trace })
      if (childBlocked) assert.equal(calls('gate'), 1, context)
      if (expected.includes(job)) assert.ok(calls('worker') > 0, context)
      for (const e of all) {
        const count = calls(`handle:${e.id}`)
        if (e === head && headBlocked) assert.ok(count > 0, context)
        else assert.equal(count, Number(expected.includes(e)), context)
        if (expected.includes(e)) assert.ok(calls(`ask:${e.id}`) > 0, context)
      }
      const completed = headBlocked ? [job, notice] : all
      assert.deepEqual(saved, new Map(completed.map(e => [key(e), true])), context)
    }

    await reopen([job, notice])
    // Isolate each cause of a pending pass, then recover and reopen once more.
    childBlocked = waitFirst
    headBlocked = !waitFirst
    await reopen(headBlocked ? [] : [head, tail])
    childBlocked = headBlocked = false
    await reopen(waitFirst ? [] : [head, tail])
    await reopen([])
  }

  const fatal = new Error('child failed')
  const hosts = new Map([['broken', {
    log: Effect.succeed({ events: [] }),
    dispatch: async () => { throw fatal }
  }]])
  const progress = { load: () => undefined, save: () => assert.fail('unexpected save') }
  const dispatch = dispatcher({}, { hosts, handle: async () => 'done' }, () => undefined,
    { progress, ask: () => {} })
  await assert.rejects(dispatch(), error => error instanceof Error && !(error instanceof PendingDelivery))
}
