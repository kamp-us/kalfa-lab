import { isDeepStrictEqual as same } from 'node:util'
import type * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import type { explain } from './explain.ts'

// Expected script positions and receiver receipts come from outside the inspector.
// A receiver reply is evidence of what ran, NOT evidence the flow learned it.
type Receipt = { notebook: string, id: string, operation: string }
type Round = {
  occurrence: string
  save: Receipt & { answer: 'InvalidNote' | 'success' }
  saveAt: Diagnostic.Location
} & (
  | { phase: 'before-recovery' }
  | { phase: 'editor-wait' | 'done', editor: Receipt, editorAt: Diagnostic.Location, handlerAt: Diagnostic.Location }
)

type Explanation = ReturnType<typeof explain>
export function explainsDraft(expected: Round, actual: Explanation | undefined) {
  if (!actual) return 'inconclusive'
  const { occurrence, save, saveAt } = expected
  const first = { id: save.id, notebook: save.notebook, target: ['mine', 'save'], location: saveAt }
  if (save.operation !== 'save' || occurrence !== actual.occurrence) return 'fail'
  const waiting = { kind: 'waiting' }
  // This example checks the English advice too. A correct code and line can still
  // tell the caller to repeat a Save. A wording change needs an explicit review.
  const reports = actual.diagnostics
  const hint = 'Check the original request. Starting a new one could repeat the work.'
  if (expected.phase === 'before-recovery') {
    return same(actual.calls, [{ ...first, outcome: waiting }]) && same(reports, [{
      code: 'fabsh/unconfirmed-call', severity: 'warning', location: saveAt, hint,
      message: 'Waiting for confirmation of @mine:save.',
    }]) ? 'pass' : 'fail'
  }
  const { editor, editorAt, handlerAt } = expected
  const refused = save.answer === 'InvalidNote'
  if (editor.operation !== (refused ? 'markInvalid' : 'markSaved')) return 'fail'
  const outcome = refused ? { kind: 'refusal', tag: 'InvalidNote', handler: handlerAt } : { kind: 'success' }
  const done = expected.phase === 'done'
  const calls = [{ ...first, outcome }, {
    id: editor.id, notebook: editor.notebook, target: ['editor', editor.operation], location: editorAt,
    outcome: done ? { kind: 'success' } : waiting,
  }]
  if (!same(actual.calls, calls)) return 'fail'
  return same(reports, done ? [] : [{
    code: refused ? 'fabsh/unconfirmed-in-handler' : 'fabsh/unconfirmed-after-success',
    severity: 'warning', location: editorAt, hint,
    message: `Waiting for confirmation of @editor:${editor.operation}.`,
    relatedLocations: refused ? {
      refusal: { location: saveAt, message: '@mine:save returned InvalidNote.' },
      handler: { location: handlerAt, message: 'The flow entered the InvalidNote handler.' },
    } : { success: { location: saveAt, message: '@mine:save succeeded.' } },
  }]) ? 'pass' : 'fail'
}
