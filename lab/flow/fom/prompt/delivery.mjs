import { randomUUID } from 'node:crypto'
import { Effect, Result } from 'effect'
import { open } from '@kalfa/program/lab'
import { PendingDelivery } from '../demo/session.mjs'
import { journal, Listener, liveListener, log } from '../composition/programs.mjs'

// Delivery is an operation too. A stopped caller may have lost its answer
// even when the destination already has the report. Never infer acceptance
// from matching data: two distinct reports can have identical fields.
export const delivery = (dir, progress) => Effect.gen(function* () {
  const host = yield* open(Listener,liveListener(dir),journal(dir,'listener'))
  const [birth] = yield* Effect.promise(() => log(dir,'listener',Listener))
  const notebook = birth.state.notebook
  async function receive(event, data) {
    const key = JSON.stringify(['forward',event])
    const prior = progress.load(key)
    const request = prior ?? {notebook,id:randomUUID(),input:data}
    if (request.notebook !== notebook) throw new PendingDelivery('Original report listener unavailable')
    const lookup = prior && !prior.retry
    if (!lookup) progress.save(key,{...request,retry:false})
    const api = lookup ? host.recover({_tag:'OutcomeUnknown',notebook,id:request.id}) : host.client(request.id)
    const result = await Effect.runPromise(Effect.result(api.operations.receive(request.input)))
    if (Result.isSuccess(result)) return
    if (!lookup && result.failure._tag === 'NotAccepted') progress.save(key,{...request,retry:true})
    throw new PendingDelivery(`Unconfirmed report: ${result.failure._tag}`)
  }
  return {notebook, receive}
})
