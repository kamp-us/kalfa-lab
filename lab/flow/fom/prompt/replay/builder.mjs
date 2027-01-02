import assert from 'node:assert/strict'

export async function check(run) {
  const path = './exports/mix.wav'
  const notes = [
    { id: 7, text: `${path}: first` },
    { id: 8, text: `${path}: second` },
  ]
  function opaque(value) {
    assert.ok(typeof value === 'string' && value.length > 0, 'expected a nonempty opaque ID')
    return value
  }

  for (const cut of ['watch', 'brief', 'listener', 'clean']) {
    const rows = await run([{ cut }])
    // Bind opaque IDs once, then require every snapshot to use those same IDs.
    const final = rows?.[0]?.frames?.[3]
    const changes = [0, 1].map(i => opaque(final?.scans?.[i]?.change))
    const notebooks = [0, 1].map(i => opaque(final?.sends?.[i]?.notebook))
    const requests = [0, 1, 2, 3].map(i => opaque(final?.sends?.[i]?.request))
    assert.notEqual(changes[0], changes[1])
    assert.notEqual(notebooks[0], notebooks[1])
    assert.equal(new Set(requests).size, 4)

    const scans = changes.map(change => ({ path, change }))
    const reviews = scans.map((scan, i) => ({ ...scan, notes: notes.slice(0, i + 1) }))
    const reports = reviews.map(({ path, change, notes }) => ({ path, change, ids: notes.map(n => n.id) }))
    const sends = [reviews[0], reports[0], reviews[1], reports[1]].map((input, i) => ({
      operation: i % 2 === 0 ? 'review' : 'receive',
      request: requests[i], notebook: notebooks[i % 2], input,
    }))
    function frame(scanCount, reviewCount, received) {
      return {
        scans: scans.slice(0, scanCount),
        reviews: reviews.slice(0, reviewCount),
        reports: reports.slice(0, reviewCount),
        inbox: reports.slice(0, received),
        sends: sends.slice(0, reviewCount + received),
      }
    }
    const completeA = frame(1, 1, 1)
    const initial = cut === 'watch' ? frame(1, 0, 0) : cut === 'brief' ? frame(1, 1, 0) : completeA
    assert.deepStrictEqual(rows, [{
      stop: cut === 'clean' ? 0 : 'SIGKILL',
      frames: [initial, completeA, completeA, frame(2, 2, 2)],
    }], `unexpected history for ${cut}`)
  }
}
