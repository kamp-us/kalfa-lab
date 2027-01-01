import assert from 'node:assert/strict'

export function sharedSnapshot(rows) {
  const owners = new WeakMap()
  function visit(value, i) {
    if (!value || typeof value !== 'object') return false
    if (owners.has(value)) return owners.get(value) !== i
    owners.set(value, i)
    return Object.values(value).some(child => visit(child, i))
  }
  return rows.some(visit)
}

const commits = records => records.filter(({record}) => record.msg?._tag === 'step_ok').length

// Check each interval, including the silent one before recovery. Dispatches are
// execution evidence for this implementation, not a promise about all senders.
export function evidence({source,steps}, rows) {
  assert.equal(rows.length,steps.length)
  assert.equal(sharedSnapshot(rows.map(row => row.snapshot)),false,'shared snapshots')
  const identities = new Map()
  const final = source.startsWith('events received!')
  let event, end = null, recorded = 0, pings = 0
  for (const [i, step] of steps.entries()) {
    const {trace, sender, launch, audit, parent, snapshot} = rows[i]
    const previous = rows[i-1]?.trace ?? []
    assert.deepEqual(trace.slice(0,previous.length), previous)
    const delta = trace.slice(previous.length)
    assert.deepEqual(launch, {start:'Overnight',source})
    if (step.op === 'parent') pings++
    assert.equal(commits(parent),1+pings,'one launch and every independent ping')
    const request = step.op === 'comment' || step.op === 'race'
    const accepted = request && !end
    if (step.op === 'race') {
      assert.deepEqual(delta[0].ready,[step.second,step.first])
      assert.deepEqual(delta.filter(t=>t.attempt),[
        {attempt:step.first, priorEnding:null}, {attempt:step.second, priorEnding:sender.ending},
      ])
    }
    if (accepted) {
      event = {name:'received',data:{commentId:step.id ?? step.first}}
      if (final) end = event
    }
    assert.deepEqual(sender.ending,end)
    const replay = step.op === 'restart' && steps[i-1]?.cut
    const expected = (accepted && step.cut !== 'saved') || replay ? 1 : 0
    const sends = delta.filter(t=>t.invocation)
    assert.equal(sends.length,expected,`dispatch count at ${i+1}`)
    if (expected) {
      const [{invocation,event:payload}] = sends
      assert.deepEqual(payload,event)
      if (replay === 'audited') assert.deepEqual(identities.get(invocation),event,'retry identity')
      else {
        assert.ok(!identities.has(invocation),'unrelated comment reused a delivery ID')
        identities.set(invocation,event)
        recorded++
      }
    }
    assert.equal(commits(audit),recorded,'Audit commits')
    assert.equal(snapshot.audit.length,recorded,'visible Audit entries')
    assert.equal(sender.confirmed,sender.events.length - (step.cut ? 1 : 0))
  }
}
