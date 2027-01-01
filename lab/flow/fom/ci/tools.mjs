import { Program } from '@kalfa/program'
import { Effect, Schema } from 'effect'
import { Native } from '../../host.ts'
import { runInput, result } from './pull-request.mjs'

const snapshot = Schema.Struct({ commit: Schema.String, directory: Schema.NonEmptyString })
const Git = Program.make('Git', {
  args: {}, events: {}, outputs: {},
  operations: { checkout: { input: runInput, success: snapshot, error: Schema.Never } },
})
const Node = Program.make('Node', {
  args: {}, events: {}, outputs: {},
  operations: { test: { input: snapshot, success: result, error: Schema.Never } },
})
export const tools = { git: Git, node: Node }

export function toolEntries(repo, observe, ran = () => {}) {
  const git = Git.implement(() => Effect.succeed({
    outputs: {}, operations: {
      checkout: ({ commit }) => Effect.sync(() => {
        observe({ operation: 'checkout', commit })
        return repo.checkout(commit)
      }),
    },
  }))
  const node = Node.implement(() => Effect.succeed({
    outputs: {}, operations: {
      test: input => Effect.promise(async () => {
        const { commit } = input
        observe({ operation: 'test', commit })
        const { tested, exit, evidence } = await repo.test(input)
        ran({ commit, tested, exit })
        return { commit, verdict: exit === 0 ? 'passed' : 'failed', evidence }
      }),
    },
  }))
  return { git: new Native(Git, git), node: new Native(Node, node) }
}
