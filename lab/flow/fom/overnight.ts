import { readFileSync } from 'node:fs'
import { Program } from '@kalfa/program'
import { Effect, Schema } from 'effect'
import { Native, guardScript, connectNative, nativeCaller, checkpoints, reviewResults } from '../host.ts'
import { readScript } from './script.ts'
import { link } from './engine.ts'
import { Checks, checking, Feedback as Direct, Repair as OriginalRepair, type Comment } from '../overnight.ts'
import type { Outcome, Request } from './fom.ts'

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
  observe: (kind: 'send' | 'lookup', request: Request, result: Outcome) => void
  opened?: (alias: string) => void
  state?: (id: string, saved: unknown) => void
  mapped: (result: unknown) => void
  received: (flag: typeof Flag.Type) => void
}

export function programs({ prepare, inspect, received }: Services) {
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
  const room = new Map(Object.entries(programs(services)))
  const declarations = Object.fromEntries(Array.from(room, ([name, entry]) => [name, entry.program]))
  const script = readScript({path, text})
  const plan = link(script, declarations)
  const [definition] = plan.definitions
  if (!definition || plan.definitions.length !== 1 || plan.forward) throw Error('Expected one Overnight handler')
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
  return { plan, room, definition, verifier: check.operation.binding, recipient: flag.operation.binding }
}

// The fixture supplies disk storage, comments and observations. The same
// launch and event handling as Remind decide what opens and which calls run.
export function session(directory: string, services: Services, text: string) {
  const {plan, room, definition, verifier, recipient} = checkScript(text, services)
  const [sourceAlias, eventName] = definition.when
  return Effect.gen(function* () {
    guardScript(directory, JSON.stringify(['/overnight.fab', text]))
    const job = yield* plan.launch(({alias, name}) => Effect.gen(function* () {
      const host = yield* connectNative(directory, alias, room.get(name)!)
      services.opened?.(host.alias)
      return {...host, invoke:nativeCaller(host, NeedsDecision, services)}
    }))
    const store = checkpoints(directory)
    const source = job.hosts.get(sourceAlias)!
    return async (item?: Comment) => {
      if (item) await Effect.runPromise(source.call('send', item.id, 'receive', item))
      const statuses = []
      for (const event of (await Effect.runPromise(source.log)).events) {
        if (event.source[1] !== eventName) continue
        statuses.push(await job.handle(event, {
          key: occurrence => occurrence.id, mapped: services.mapped, load: store.load,
          save(id, saved) {
            store.save(id, saved)
            services.state?.(id, store.load(id))
          },
        }))
      }
      return Effect.runPromise(reviewResults(job.hosts, verifier, recipient, statuses))
    }
  })
}

export function start(directory: string, item: Comment | undefined, services: Services,
  text = readFileSync(new URL('./overnight.fab', import.meta.url), 'utf8')) {
  const open = session(directory, services, text)
  return Effect.runPromise(Effect.scoped(Effect.flatMap(open, receive => Effect.promise(() => receive(item)))))
}
