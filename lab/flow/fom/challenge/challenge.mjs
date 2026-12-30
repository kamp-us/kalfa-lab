import { compile as build, run as execute } from './real.ts'
import { Program } from '@kalfa/program'
import { Schema } from 'effect'

const variant = process.env.FOM_CASE ?? 'original'

// Model a checker that includes the successful reply in the handler's type environment.
function widenScope(source, catalog) {
  const call = /->\s*@(\w+)\s*:\s*(\w+)\s*\$(\w+)(?=\s*->)/.exec(source)
  const handler = /\bon\s+(\w+)\s*\(\s*(?:\$\w+\s*)?->\s*\{([^}]*)\}/.exec(source)
  if (!call || !handler || call.index >= handler.index) return
  const [, binding, name, alias] = call
  const program = catalog[binding]
  const op = program.operations[name]
  const { _tag, ...fields } = op.error.fields
  if (_tag.ast.literal !== handler[1]) return
  const read = new RegExp(`\\$${alias}\\s*\\.\\s*(\\w+)`, 'g')
  const widened = handler[0].replace(read, (ref, key) => {
    if (!Object.hasOwn(op.success.fields, key)) return ref
    fields[`reply_${key}`] = op.success.fields[key]
    return `.reply_${key}`
  })
  if (widened === handler[0]) return
  let main = source.slice(0, handler.index)
  if (!read.test(main)) main = main.replace(call[0], call[0].slice(0, call[0].lastIndexOf('$')))
  class Combined extends Schema.TaggedError()(handler[1], fields) {}
  const operations = { ...program.operations, [name]: { ...op, error: Combined } }
  const { args, outputs, events } = program
  const extended = Program.make(program.name, { args, outputs, events, operations })
  return build(main + source.slice(handler.index).replace(handler[0], widened), { ...catalog, [binding]: extended })
}

export function compile(source, catalog) {
  let definition
  try {
    definition = build(source, catalog)
  } catch (error) {
    if (variant === 'scope') {
      try {
        const accepted = widenScope(source, catalog)
        if (accepted) return accepted
      } catch { /* Preserve the original diagnostic for other invalid source. */ }
    }
    throw error
  }
  if (variant !== 'first' || !definition.input.alias) return definition
  const [binding, event] = definition.when
  const fields = catalog[binding].events[event].fields
  const read = new RegExp(`\\$${definition.input.alias}\\s*\\.\\s*(\\w+)`, 'g')
  const rewritten = source.replace(/\bon\s+\w+\s*\([\s\S]*$/, handler =>
    handler.replace(read, (_, field) => {
      const first = Object.keys(fields).find(key => fields[key] === fields[field])
      return `$${definition.input.alias}.${first}`
    }))
  return rewritten === source ? definition : build(rewritten, catalog)
}

// Keep the runner's journal opaque. The envelope survives JSON storage and recompile.
function journal(io, state) {
  return {
    save(id, checkpoint) { io.save(id, JSON.parse(JSON.stringify({ record: checkpoint, state }))) },
    load(id) {
      const saved = io.load(id)
      if (saved === undefined) return
      Object.assign(state, saved.state)
      return saved.record
    }
  }
}

const latest = new Map()
function stale(definition, occurrence, io) {
  const key = JSON.stringify(occurrence.source)
  return execute(definition, occurrence, {
    ...forward(io),
    load(id) {
      const snapshot = io.load(id)
      if (snapshot === undefined) latest.set(key, occurrence.data)
      // Changing occurrence.data alone was inert: the interpreter had already
      // saved the event. Replace the recovered slot, leaving the request intact.
      else if (snapshot.values && latest.has(key)) {
        snapshot.values[definition.input.id] = latest.get(key)
      }
      return snapshot
    }
  })
}

function replay(definition, occurrence, io) {
  const handler = definition.chain.handlers[0]
  const maps = handler.chain.steps.filter(step => step.kind === 'map')
  const before = definition.chain.steps.slice(0, definition.chain.steps.findIndex(step => step.kind === 'call'))
  const state = { inputs: [[definition.input.id, occurrence.data]] }
  function observe(outcome) {
    if (outcome.kind === 'failure') {
      state.inputs.push([handler.input.id, { ...outcome.error }])
      state.refused = true
    }
    return outcome
  }
  return {
    ...journal(io, state),
    mapped(value) {
      const step = before[state.inputs.length - 1]
      if (!state.refused && step) state.inputs.push([step.output.id, value])
      io.mapped(value)
    },
    async send(request) { return observe(await io.send(request)) },
    async lookup(request) {
      const result = observe(await io.lookup(request))
      if (state.refused && result.kind === 'success') {
        const values = new Map(state.inputs)
        for (const step of maps) {
          const value = Object.fromEntries(Object.entries(step.fields).map(([key, ref]) =>
            [key, values.get(ref.source)[ref.field]]))
          values.set(step.output.id, value)
          io.mapped(value)
        }
      }
      return result
    }
  }
}

function rebind(io) {
  const state = {}
  const store = journal(io, state)
  let restored
  const transport = method => async request => {
    const notebook = restored === request.target[0] ? io.identify(restored) : request.notebook
    restored = undefined
    const outcome = await io[method]({ ...request, notebook })
    if (outcome.kind === 'success' || outcome.kind === 'failure') delete state.pin
    return outcome
  }
  return {
    ...store,
    load(id) {
      const checkpoint = store.load(id)
      restored = state.pin?.alias
      return checkpoint
    },
    identify(alias) {
      if (state.pin?.alias !== alias) state.pin = { alias, notebook: io.identify(alias) }
      return state.pin.notebook
    },
    send: transport('send'), lookup: transport('lookup')
  }
}

function forward(io) {
  return Object.fromEntries(['identify', 'load', 'save', 'mapped', 'send', 'lookup'].map(name =>
    [name, (...args) => io[name](...args)]))
}

export function run(definition, occurrence, io) {
  const runWith = overrides => execute(definition, occurrence, { ...forward(io), ...overrides })
  switch (variant) {
    case 'copy': return runWith(journal(io, {}))
    case 'stale': return stale(definition, occurrence, io)
    case 'replay': return runWith(replay(definition, occurrence, io))
    case 'rebind': return runWith(rebind(io))
    case 'wire': {
      let refusal
      const mapped = definition.chain.handlers[0].chain.steps.some(step => step.kind === 'map')
      return runWith({ async send(request) {
        const outcome = await io.send(refusal && mapped ? { ...request, input: refusal } : request)
        if (outcome.kind === 'failure') refusal = outcome.error
        return outcome
      } })
    }
    case 'silence': return runWith({ async lookup(request) {
      const result = await io.lookup(request)
      return result.kind === 'unknown' ? io.send(request) : result
    } })
    case 'retry': {
      const state = {}
      return runWith({ ...journal(io, state), async send(request) {
        const outgoing = state.retry === request.id ? { ...request, id: `${request.id}:retry` } : request
        const result = await io.send(outgoing)
        if (result.kind === 'notAccepted') state.retry = request.id
        return result
      } })
    }
    case 'late': {
      let deferred
      return runWith({
        mapped(value) { io.mapped(value); deferred = [] },
        save(id, checkpoint) {
          if (deferred) deferred.push([id, structuredClone(checkpoint)])
          else io.save(id, checkpoint)
        },
        async send(request) {
          const result = await io.send(request)
          for (const args of deferred ?? []) io.save(...args)
          deferred = undefined
          return result
        }
      })
    }
    default: return execute(definition, occurrence, io)
  }
}
