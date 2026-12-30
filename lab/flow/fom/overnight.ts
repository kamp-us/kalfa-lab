import { readFileSync } from 'node:fs'
import { Program } from '@kalfa/program'
import { Effect, Schema } from 'effect'
import { Native, launch, prepareScript } from '../host.ts'
import { Checks, checking, Feedback as Direct, Repair as OriginalRepair, type Comment } from '../overnight.ts'
import { compile, run } from './fom.ts'

// Same comment, successful proposal and Checks. Repair no longer has to echo
// the comment on failure, and Feedback doesn't take a Repair error as input.
export class NeedsDecision extends Schema.TaggedError<NeedsDecision>()('NeedsDecision', {
  reason: Schema.NonEmptyString,
}) {}
const Flag = Schema.Struct({ commentId: Schema.NonEmptyString, reason: Schema.NonEmptyString })
const Repair = Program.make('Repair', {
  args: {}, outputs: {}, events: {},
  operations: { propose: { ...OriginalRepair.operations.propose, error: NeedsDecision } },
})
const Feedback = Program.make('Feedback', {
  args: {}, outputs: {}, events: { commented: Direct.events.commented, flagged: Flag },
  operations: {
    receive: Direct.operations.receive,
    flag: { input: Flag, success: Schema.Boolean, error: Schema.Never },
  },
})

type Services = {
  prepare: (comment: Comment) => Effect.Effect<string, NeedsDecision>
  inspect: Parameters<typeof checking>[0]
  observe: Parameters<typeof launch>[2]['observe']
  mapped: (result: unknown) => void
  received: (flag: typeof Flag.Type) => void
}

function programs({ prepare, inspect, received }: Services) {
  const repair = Repair.implement(() => Effect.succeed({ outputs: {}, operations: {
    propose: comment => Effect.map(prepare(comment), patch => ({ comment, patch })),
  } }))
  const feedback = Feedback.implement(({ emit }) => Effect.succeed({ outputs: {}, operations: {
    receive: comment => emit('commented', comment).pipe(Effect.as(true)),
    flag: Effect.fn(function* (flag: typeof Flag.Type) {
      received(flag)
      yield* emit('flagged', flag)
      return true
    }),
  } }))
  return {
    feedback: new Native(Feedback, feedback), repair: new Native(Repair, repair),
    checks: new Native(Checks, checking(inspect)),
  }
}

export function checkScript(text: string, services: Services) {
  const path = 'overnight.fab'
  const tree = { '/': { [path]: text, ...programs(services) } }
  const plan = prepareScript({ tree, path: `/${path}`, from: '/' })
  const definition = compile(plan.handler, plan.catalog, { path, text })
  // The host reads the verifier output and the flag event from the same
  // bindings selected by the checked file, not from conventional aliases.
  const { chain, when } = definition
  const [work, check] = chain.steps.filter(step => step.kind === 'call')
  const flag = chain.handlers[0]?.chain.steps.find(step => step.kind === 'call')
  if (when[1] !== 'commented' || plan.catalog[when[0]] !== Feedback ||
      work?.operation.operation !== 'propose' || plan.catalog[work.operation.binding] !== Repair ||
      check?.operation.operation !== 'verify' || plan.catalog[check.operation.binding] !== Checks ||
      flag?.operation.operation !== 'flag' || plan.catalog[flag.operation.binding] !== Feedback) {
    throw new Error('Overnight needs commented, propose, verify and flag')
  }
  return { plan, definition, verifier: check.operation.binding, recipient: flag.operation.binding }
}

export function start(directory: string, item: Comment | undefined, services: Services,
  text = readFileSync(new URL('./overnight.fab', import.meta.url), 'utf8')) {
  const { plan, definition, verifier, recipient } = checkScript(text, services)
  return launch(directory, item, services, plan, {
    when: definition.when, verifier, recipient, refusal: NeedsDecision,
    execute: (event, io) => run(definition, event, { ...io, mapped: services.mapped }),
  })
}
