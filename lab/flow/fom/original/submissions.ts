import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkAnswer, type AnswerReader, type IO, type Outcome } from '../fom.ts'

type Save = { target: readonly ['mine', 'save'], notebook: string, id: string, input: { text: string } }
type Pending = { actor: string, request: Save }
type Row = { request: Save, outcome: Outcome }

// One writer, sequential commands, trusted local files. No command text to re-evaluate.
function pending(directory: string) {
  const file = join(directory, 'pending.json')
  const entries: Pending[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
  function save(next: Pending[]) {
    writeFileSync(file + '.next', JSON.stringify(next))
    renameSync(file + '.next', file)
  }
  return {
    add(entry: Pending) { entries.push(entry); save(entries) },
    forActor(actor: string) { return entries.filter(entry => entry.actor === actor) },
    settle(rows: Row[]) {
      const answered = new Set(rows.filter(({ outcome }) =>
        outcome.kind === 'success' || outcome.kind === 'failure').map(row => row.request))
      if (answered.size) save(entries.filter(entry => !answered.has(entry.request)))
    },
  }
}

export async function submit(directory: string, actor: string, text: string, io: Pick<IO, 'identify' | 'send'>) {
  const request: Save = { target: ['mine', 'save'], id: randomUUID(), notebook: io.identify('mine'), input: { text } }
  const work = pending(directory)
  work.add({ actor, request })
  const row = { request, outcome: await io.send(structuredClone(request)) }
  work.settle([row])
  return row
}

export async function resume(directory: string, actor: string, io: AnswerReader) {
  const work = pending(directory)
  const rows: Row[] = []
  for (const { request } of work.forActor(actor)) {
    rows.push({ request, outcome: await checkAnswer(io, structuredClone(request)) })
  }
  // If a check throws before we can return the batch, leave every request checkable.
  work.settle(rows)
  return rows
}
