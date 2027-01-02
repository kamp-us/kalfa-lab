import assert from 'node:assert/strict'
import { compare } from '../receive/histories.mjs'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'

for (const [suite, check] of Object.entries({builder, blind})) {
  const jobs = []
  await compare(suite,check,job => {
    assert.ok(job.steps.length <= 10)
    jobs.push(job)
    return run(job)
  },variants,{count:4,maxCalls:10,minChanges:1})
  assert.equal(jobs.filter(job => job.final).length,2)
}
