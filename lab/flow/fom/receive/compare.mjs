import { compare } from '../receive/histories.mjs'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'

for (const [suite, check] of Object.entries({builder, blind})) {
  await compare(suite, check, run, variants)
}
