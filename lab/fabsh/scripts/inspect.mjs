import { readFileSync } from 'node:fs'
import { read } from '@kalfa/fabsh'

const path = process.argv[2]
const {nodes, faults} = read(readFileSync(path, 'utf8'), 'script', {path})
console.log(JSON.stringify({nodes, faults}, null, 2))
if (faults.length) process.exitCode = 1
