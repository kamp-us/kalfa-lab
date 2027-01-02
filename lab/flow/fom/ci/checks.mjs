import { join } from 'node:path'
import { Effect, Result } from 'effect'
import { checkpoints, connectNative, guardScript } from '../../host.ts'
import { linkOperation } from '../operation.ts'
import { Checks, GitHub } from './pull-request.mjs'
import { toolEntries, tools } from './tools.mjs'

// The host selects the implementation before checking the caller. In particular,
// never lend a broken script the native version's declaration or reply.
export const native = {
  declarations: {github:GitHub, checks:Checks},
  open({git, ran}) {
    return Effect.succeed(async request => {
      const {commit} = request.input
      const {tested,exit,evidence} = await git.check(commit)
      ran({commit,tested,exit})
      return {kind:'success', value:{commit,verdict:exit===0?'passed':'failed',evidence}}
    })
  },
}

export function scripted(file) {
  const child = linkOperation(file, tools)
  return {
    declarations: {github:GitHub, checks:child.program},
    open({dir,git,ran,observe}, outer, args = {}) {
      const configured = child.configure(args)
      const folder = join(dir, outer.replace(/[A-Z]/g, c => '~' + c.toLowerCase()))
      const receipts = join(folder, 'receipts')
      guardScript(receipts, JSON.stringify([file.path, file.text]),configured.encoded)
      return configured.launch(({alias,name,args}) => {
        const entries = toolEntries(git, call => observe({alias,...call}), ran)
        return connectNative(folder, alias, entries[name],args).pipe(Effect.map(host => ({
          alias, notebook:host.notebook,
          async invoke(method, {id,target,input}) {
            const result = await Effect.runPromise(Effect.result(host.call(method,id,target[1],input)))
            if (Result.isSuccess(result)) return {kind:'success',value:result.success}
            if (method === 'lookup' && result.failure._tag === 'OutcomeUnknown') return {kind:'unknown'}
            throw result.failure
          },
        })))
      }, checkpoints(receipts)).pipe(Effect.map(instance => (request, method = 'send') => instance.invoke(method, request)))
    },
  }
}
