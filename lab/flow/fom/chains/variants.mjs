import { Program } from '@kalfa/program'
import { Schema } from 'effect'

const calls = text => [...text.matchAll(/@([\w-]+)\s*:\s*([\w-]+)/g)]
const main = text => text.split(/\s+on\s+[A-Za-z]/, 1)[0]
const compiler = change => ({ compile, run }) => ({
  compile: (text, catalog) => change(compile, text, catalog), run
})

export const variants = {
  copy: ({ compile, run }) => ({
    compile: (text, catalog) => compile(text, { ...catalog }),
    run: (definition, event, io) => run(definition, structuredClone(event), {
      ...io, save: (id, state) => io.save(id, structuredClone(state))
    })
  }),

  // Mistake a trailing projection for a discardable result.
  discardProjection: compiler((compile, text, catalog) =>
    compile(text.replace(/->\s*\{[^{}]*\}\s*(?=\))/g, ''), catalog)),

  // Retain the old requirement for a continuation on the success edge.
  requireContinuation: compiler((compile, text, catalog) => {
    const definition = compile(text, catalog)
    if (main(text) !== text && calls(main(text)).length === 1)
      throw new Error('Expected a success continuation after the fallible call')
    return definition
  }),

  // Check the first operation's declared failures only.
  overlookLaterError: compiler((compile, text, catalog) => {
    const [first, ...rest] = calls(main(text))
    const programs = { ...catalog }
    for (const [, alias, key] of rest) {
      if (alias === first[1] && key === first[2]) continue
      const program = programs[alias]
      const op = program?.operations?.[key]
      if (!op || op.error === Schema.Never) continue
      const { args, outputs, events, operations } = program
      programs[alias] = Program.make(program.name, {
        args, outputs, events,
        operations: { ...operations, [key]: { ...op, error: Schema.Never } }
      })
    }
    return compile(text, programs)
  }),

  // Prefer a captured input over the current result for compatible fields.
  staleProjection: compiler((compile, text, catalog) => {
    const definition = compile(text, catalog)
    const prefix = main(text)
    const [first] = calls(prefix)
    if (!first) return definition
    const name = prefix.slice(0, first.index).match(/\$[\w-]+(?=\s*->)/)?.[0]
    if (!name) return definition
    const tail = prefix.slice(first.index)
    const stale = tail.replace(/(:\s*)\./g, (_, colon) => `${colon}${name}.`)
    if (tail === stale) return definition
    try {
      return compile(prefix.slice(0, first.index) + stale + text.slice(prefix.length), catalog)
    } catch {
      return definition
    }
  }),

  resend: ({ compile, run }) => ({
    compile,
    run: (definition, event, io) => run(definition, event, {
      ...io, lookup: request => io.send(request)
    })
  })
}
