import { randomUUID } from 'node:crypto'
import { Effect, Schema } from 'effect'

// The question belongs to one committed occurrence, not the event's text.
// The answer belongs to the original recipient, not today's spelling of it.
// The existing calls journal is also the single record of consuming a question.
export function questions(plan, opened, progress, direct, matches) {
  if (!plan.questions.length) return
  const {alias:actor, name:operation, notebook} = opened.public
  const sources = plan.questions.map(({when:[alias,name]}) => ({
    alias, name, log:opened.hosts.get(alias).log,
    encode:Schema.encodeUnknownSync(Schema.toCodecJson(plan.catalog[alias].events[name])),
  }))
  const key = event => JSON.stringify([event.id,'question'])
  function ask(event) {
    if (!sources.some(s => s.alias === event.source[0] && s.name === event.source[1])) return
    const slot = key(event)
    if (!progress.load(slot)) progress.save(slot,{id:randomUUID(),notebook,actor,operation})
  }
  async function list() {
    const pending = [], seen = new Set()
    for (const source of sources) {
      const {events} = await Effect.runPromise(source.log)
      for (const event of events) {
        if (event.source[1] !== source.name) continue
        const row = progress.load(key(event))
        if (typeof row?.id !== 'string' || !row.id || seen.has(row.id) || row.actor !== actor ||
            row.operation !== operation || row.notebook !== notebook) throw Error('Missing original question history.')
        seen.add(row.id)
        const question = {id:row.id,actor,operation,data:source.encode(event.data)}
        const answer = direct.response(row.id)
        if (answer) {
          if (answer.actor !== actor || answer.operation !== operation || answer.notebook !== notebook ||
              !matches(question.data,answer.input)) throw Error('Answer does not belong to the original question.')
        } else pending.push(question)
      }
    }
    direct.checkQuestions(seen)
    return opened.public.ended?.() ? [] : pending
  }
  return {ask,list,matches}
}
