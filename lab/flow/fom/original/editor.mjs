import { Effect, Schema } from 'effect'
import { Program } from '@kalfa/program'

const mark = fields => ({ input: Schema.Struct(fields), success: Schema.Boolean, error: Schema.Never })
export const Editor = Program.make('Editor', {
  args: {}, outputs: {}, events: { submitted: Schema.Struct({ id: Schema.String, text: Schema.String }) },
  operations: { markSaved: mark({ draftId: Schema.String, noteId: Schema.Int }), markInvalid: mark({ draftId: Schema.String }) },
})
// The editor journal records which draft received each answer.
export const editor = Editor.implement(() => Effect.succeed({ outputs: {}, operations: {
  markSaved: () => Effect.succeed(true), markInvalid: () => Effect.succeed(true),
} }))
