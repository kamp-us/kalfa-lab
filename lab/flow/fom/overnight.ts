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

export function start(directory: string, item: Comment | undefined, services: Services,
  text = readFileSync(new URL('./overnight.fab', import.meta.url), 'utf8')) {
  const tree = { '/': { 'overnight.fab': text, ...programs(services) } }
  const plan = prepareScript({ tree, path: '/overnight.fab', from: '/' })
  const definition = compile(plan.handler, plan.catalog)
  // The host reads the verifier output and the flag event from the same
  // bindings selected by the checked file, not from conventional aliases.
  const { chain, when } = definition
  const verifier = chain.steps.findLast(step => step.kind === 'call')!.operation.binding
  const recipient = chain.handlers[0]!.chain.steps.findLast(step => step.kind === 'call')!.operation.binding
  if (plan.catalog[when[0]] !== Feedback || plan.catalog[verifier] !== Checks || plan.catalog[recipient] !== Feedback)
    throw new Error('Unexpected Overnight Programs')
  return launch(directory, item, services, plan, {
    when, verifier, recipient, refusal: NeedsDecision,
    execute: (event, io) => run(definition, event, { ...io, mapped: services.mapped }),
  })
}
