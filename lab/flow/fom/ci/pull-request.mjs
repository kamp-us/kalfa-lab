import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'

const commit = S.String
export const runInput = S.Struct({commit})
export const result = S.Struct({commit,verdict:S.Literals(['passed','failed']),evidence:S.NonEmptyString})
const pushed = S.Struct({sha:commit,author:S.String,key:S.String})
export const GitHub = Program.make('GitHub', {
  args:{repo:S.Literal('kamp-us/kalfa-lab')}, events:{pushed}, outputs:{},
  operations:{report:{input:result,success:S.Boolean,error:S.Never}},
})
export const Checks = Program.make('Checks', {
  args:{}, events:{}, outputs:{},
  operations:{run:{input:runInput,success:result,error:S.Never}},
})

// Local stand-in for a single PR. Only a push changes the current commit.
// A late result belongs in history, not on the newer commit.
export function pullRequest(dir) {
  const file = join(dir,'pr.json')
  const read = () => existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : {pushes:[],reports:[]}
  function save(state) {
    writeFileSync(file+'.next',JSON.stringify(state))
    renameSync(file+'.next',file)
  }
  return {
    push(event) {
      const state = read()
      state.pushes.push(S.decodeUnknownSync(pushed)(event))
      save(state)
    },
    report(value) {
      const state = read()
      if (!state.pushes.some(push => push.sha === value.commit)) throw Error('Not a commit on this PR')
      state.reports.push(S.decodeUnknownSync(result)(value))
      save(state)
      return true
    },
    view() {
      const {pushes,reports} = read()
      const commit = pushes.at(-1)?.sha
      const current = !commit ? null : reports.findLast(row => row.commit === commit) ??
        {commit,verdict:'pending',evidence:null}
      return {pushes,reports,current}
    },
  }
}
