import { Effect } from 'effect'

const review = (program, args) => program.args?.repository && program.args?.options &&
  args && typeof args.repository === 'string' && typeof args.options?.branch === 'string' &&
  typeof args.options.depth === 'number'

function variant(name, change, valid = false) {
  return { name, ...(valid && { valid }), wrap: open => {
    const starts = new WeakMap()
    return (program, setup, journal, args) => Effect.suspend(() => {
      if (!review(program, args)) return open(program, setup, journal, args)
      const first = starts.get(journal)
      const next = change(structuredClone(args), first)
      const result = open(program, setup, journal, next)
      return first || valid ? result : Effect.tap(result, () =>
        Effect.sync(() => { starts.set(journal, structuredClone(next)) }))
    })
  } }
}

export const variants = [
  variant('drift on reopen', (a, first) => {
    if (first) a.options.branch += '-other'
    return a
  }),
  variant('ignore changed options', (a, first) => {
    if (first) a.options = first.options
    return a
  }),
  variant('ignore changed repository', (a, first) => {
    if (first) a.repository = first.repository
    return a
  }),
  variant('discard extra fields', ({ repository, options: { branch, depth } }) =>
    ({ repository, options: { branch, depth } })),
  variant('round fractional depth', a => {
    a.options.depth = Math.round(a.options.depth)
    return a
  }),
  variant('reverse keys', a => {
    const reverse = obj => Object.fromEntries(Object.entries(obj).reverse())
    return reverse({ ...a, options: reverse(a.options) })
  }, true),
  variant('deferred clone', a => a, true)
]
