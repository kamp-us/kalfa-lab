import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { observe } from './subject.mjs'
import { compareSuites } from '../prompt/comparison.mjs'

await compareSuites({builder,blind,run:observe,variants,normalize:rows => rows,budget:{jobs:9,steps:9}})
