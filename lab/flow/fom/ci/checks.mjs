import { join } from 'node:path'
import { Effect } from 'effect'
import { connectNative } from '../../host.ts'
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
    open({dir,git,ran,observe}, outer) {
      const folder = join(dir, outer.replace(/[A-Z]/g, c => '~' + c.toLowerCase()))
      return child.launch(({alias,name}) => {
        const entries = toolEntries(git, call => observe({alias,...call}), ran)
        return connectNative(folder, alias, entries[name]).pipe(Effect.map(host => ({
          alias, notebook:host.notebook,
          async invoke(method, {id,target,input}) {
            const value = await Effect.runPromise(host.call(method,id,target[1],input))
            return {kind:'success',value}
          },
        })))
      }).pipe(Effect.map(instance => request => instance.invoke('send',request)))
    },
  }
}
