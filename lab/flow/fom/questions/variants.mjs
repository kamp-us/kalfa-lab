const sibling = target => target === 'left' ? 'right' : 'left'

function misroute(method) {
  return {
    name: `${method} reaches the sibling`, valid: false,
    change(frames, { target }) {
      for (const frame of frames) {
        frame.attempts = frame.attempts.map(a => a.method === method
          ? { ...a, child: sibling(target) } : a)
      }
      return frames
    },
  }
}

// Insert one extra native send at the same position in every subsequent snapshot.
function extraSend(frames, index, send) {
  const offset = frames[index].attempts.length
  for (const frame of frames.slice(index)) {
    frame.attempts = frame.attempts.slice()
    frame.attempts.splice(offset, 0, structuredClone(send))
  }
  return frames
}

export const variants = [
  misroute('send'),
  misroute('lookup'),
  {
    name: 'journal credits the sibling', valid: false,
    change(frames, { target }) {
      for (const frame of frames) {
        frame.applied = frame.applied.map(a => ({ ...a, child: sibling(target) }))
      }
      return frames
    },
  },
  {
    name: 'stale answer dispatched before rejection', valid: false,
    change(frames, { steps }) {
      const accepted = new Map()
      for (const [i, frame] of frames.entries()) {
        const n = steps[i].answer
        if (frame.reply?.kind === 'success') {
          accepted.set(n, frame.attempts.at(-1))
        } else if (frame.reply?.kind === 'error' && accepted.has(n) && frame.open.length) {
          const send = accepted.get(n)
          return extraSend(frames, i, { ...send, input: { ...send.input, decision: steps[i].decision } })
        }
      }
      return frames
    },
  },
  {
    name: 'restart resends a successful answer', valid: false,
    change(frames, { steps }) {
      const i = frames.findIndex((frame, i) => steps[i] === 'restart' && frame.applied.length)
      return extraSend(frames, i, frames[i].attempts.find(a => a.method === 'send'))
    },
  },
  {
    name: 'question id keyed only by path', valid: false,
    change(frames) {
      const ids = new Map()
      for (const frame of frames) {
        for (const q of frame.open) {
          if (!ids.has(q.data.path)) ids.set(q.data.path, q.id)
          q.id = ids.get(q.data.path)
        }
      }
      return frames
    },
  },
  {
    name: 'identical edits share a change throughout the trace', valid: false,
    change(frames) {
      const paths = new Map(), changes = new Map()
      for (const frame of frames) {
        for (const { data } of frame.open) {
          if (!paths.has(data.path)) paths.set(data.path, data.change)
          changes.set(data.change, paths.get(data.path))
        }
      }
      for (const frame of frames) {
        const records = frame.open.map(q => q.data).concat(
          frame.attempts.map(a => a.input), frame.applied.map(a => a.input))
        if (Array.isArray(frame.reply)) {
          for (const row of frame.reply) records.push(row.input, row.reply.value)
        } else if (frame.reply?.kind === 'success') records.push(frame.reply.value)
        for (const record of records) record.change = changes.get(record.change)
      }
      return frames
    },
  },
  {
    name: 'history reports the opposite decision', valid: false,
    change(frames) {
      for (const frame of frames) {
        if (!Array.isArray(frame.reply)) continue
        frame.reply = frame.reply.map(row => ({ ...row, reply: { ...row.reply,
          value: { ...row.reply.value, decision: row.input.decision === 'keep' ? 'redo' : 'keep' },
        } }))
      }
      return frames
    },
  },
  {
    name: 'alternate diagnostic without source column', valid: true,
    change(frames) {
      for (const frame of frames) {
        if (frame.reply?.kind === 'error') frame.reply = { kind: 'error', message: 'Answer rejected.' }
      }
      return frames
    },
  },
  {
    name: 'independent native request namespace and copied input', valid: true,
    change(frames) {
      for (const frame of frames) {
        frame.attempts = frame.attempts.map(a => ({ ...a, request: `native:${a.request}`, input: { ...a.input } }))
      }
      return frames
    },
  },
]
