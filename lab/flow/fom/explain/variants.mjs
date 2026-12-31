const copy = view => structuredClone(view)

function change(view, edit) {
  const result = copy(view)
  if (result) for (const call of result.calls) edit(call)
  return result
}

export const variants = {
  copy,
  // Two drafts invoking the same written reference get the same request id.
  siteAsId: view => change(view, call => {
    const { path, line, column } = call.location
    call.id = `${path}:${line}:${column}`
  }),
  currentNotebook: view => change(view, call => {
    if (call.target[0] === 'mine') call.notebook = 'B'
  }),
  waitingAsRetry: view => change(view, call => {
    if (call.outcome.kind === 'waiting') call.outcome = { kind: 'retry' }
  }),
  retryAsWaiting: view => change(view, call => {
    if (call.outcome.kind === 'retry') call.outcome = { kind: 'waiting' }
  }),
  staleSaveLine: view => change(view, call => {
    if (call.target[1] === 'save') call.location.line = 3
  }),
  handlerAtTag: view => change(view, call => {
    if (call.outcome.kind === 'refusal') call.outcome.handler.column += 'on '.length
  }),
}
