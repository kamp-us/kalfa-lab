import assert from 'node:assert/strict';

export async function check(run) {
  const path = './exports/mix.wav';
  const notes = [
    { id: 7, text: `${path}: first` },
    { id: 8, text: `${path}: second` },
  ];

  function distinct(ids) {
    for (const id of ids) assert.ok(typeof id === 'string' && id.length > 0);
    assert.equal(new Set(ids).size, ids.length);
    return ids;
  }

  for (const cut of ['watch', 'brief', 'listener', 'clean']) {
    const rows = await run([{ cut }]);
    const last = rows?.[0]?.frames?.[3];
    const changes = distinct([last?.scans?.[0]?.change, last?.scans?.[1]?.change]);
    const requests = distinct([0, 1, 2, 3].map(i => last?.sends?.[i]?.request));
    const notebooks = distinct([last?.sends?.[0]?.notebook, last?.sends?.[1]?.notebook]);

    const scans = changes.map(change => ({ path, change }));
    const reviews = scans.map((scan, i) => ({ ...scan, notes: notes.slice(0, i + 1) }));
    const reports = reviews.map(({ path, change, notes }) => ({ path, change, ids: notes.map(n => n.id) }));
    const sends = requests.map((request, i) => ({
      operation: i % 2 ? 'receive' : 'review',
      request,
      notebook: notebooks[i % 2],
      input: (i % 2 ? reports : reviews)[Math.floor(i / 2)],
    }));

    function frame(scanned, reviewed, received) {
      return {
        scans: scans.slice(0, scanned),
        reviews: reviews.slice(0, reviewed),
        reports: reports.slice(0, reviewed),
        inbox: reports.slice(0, received),
        sends: sends.slice(0, reviewed + received),
      };
    }

    const completeA = frame(1, 1, 1);
    const first = cut === 'watch' ? frame(1, 0, 0) : cut === 'brief' ? frame(1, 1, 0) : completeA;
    assert.deepStrictEqual(rows, [{
      stop: cut === 'clean' ? 0 : 'SIGKILL',
      frames: [first, completeA, completeA, frame(2, 2, 2)],
    }], cut);
  }
}
